// SPDX-License-Identifier: AGPL-3.0-only
// The tools for an existing house: what hangs on which circuit, what was tested, and what is left before the inspection. They do what the pages
// Overzicht, Kringen and Testen do (frontend/src/features), with the same model.
import {CABLE_PLACEMENTS} from '../../../../frontend/src/model/boardLayout.js'
import {circuitCalculation} from '../../../../frontend/src/model/calculations.js'
import {cableProblem, differentialRows, missingSpecs, proposedCable, readBreaker, withCircuitProperties, withDifferential} from '../../../../frontend/src/model/cables.js'
import {ASSUMED, notesOf, TESTED, withCertainty, withCheck, withNote, withNoteChanged, withTest} from '../../../../frontend/src/model/checks.js'
import {matchesRow, nextToTest, perBoard, ROW_FILTERS, testProgress, testReason} from '../../../../frontend/src/model/circuitRows.js'
import {unplacedNodes} from '../../../../frontend/src/model/project.js'
import {rulesNotApplicable} from '../../../../frontend/src/model/rules.js'
import {controlsOf, otherCandidates, typeOfNew, withLoosePoint, withMovedPoint, withNewPoint, withoutPoint, withSplitPoint, withUnplugged} from '../../../../frontend/src/model/testRound.js'
import {findNode, updateNode} from '../../../../frontend/src/model/tree.js'
import {nextJobs, readiness} from '../../../../frontend/src/model/workList.js'
import {jobText} from '../../../../frontend/src/model/workText.js'
import {allTypes, symbolName, typeOf} from '../../../../frontend/src/symbols/symbolLibrary.js'
import {Refused} from '../work.js'

const text = (value) => String(value ?? '').trim(),
    filled = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== false && !(Array.isArray(value) && !value.length)))
const breakerOf = (row) => (row.unprotected ? 'none' : (row.curve || '') + (row.amp || '?') + (row.poles > 2 ? ' ' + row.poles + 'P' : ''))
const positionOf = (row) => [row.rail && 'row ' + row.rail, row.slot && 'place ' + row.slot].filter(Boolean).join(', '),
    noteTexts = (notes) => notes.map((note) => note.text)

/** One circuit by its id, its letter, its name, or letter and name; refuses when it is not clear which one. */
export const findCircuit = ({rows}, wanted) => {
    const given = text(wanted),
        lower = given.toLowerCase(),
        by = (test) => rows.filter(test),
        found = [(row) => row.id === given, (row) => row.letter.toLowerCase() === lower, (row) => row.name.toLowerCase() === lower || row.title.toLowerCase() === lower, (row) => lower.length > 2 && matchesRow({...row, points: [], rooms: [], check: null}, lower)].map(by).find((list) => list.length) || []
    if (found.length === 1) return found[0]
    if (!found.length) throw new Refused(`no circuit "${given}": use list_circuits to find it`)
    throw new Refused(`"${given}" can be ${found.slice(0, 8).map((row) => `${row.id} (${row.title || 'no name'}, ${row.board})`).join(' or ')}: give the id`)
}
const pointView = (row, point) => {
    const check = row.check || {},
        state = (check.off || []).includes(point.id) ? 'went off' : (check.on || []).includes(point.id) ? 'stayed on' : (check.known || []).includes(point.id) ? 'certain' : row.status === TESTED ? 'certain' : 'not seen'
    return filled({id: point.id, name: point.name || point.typeName, type: point.typeName, mark: point.mark, count: point.count > 1 ? point.count : undefined, rooms: [...new Set(point.places.map((place) => place.room).filter(Boolean))], controlled_by: point.controlledBy, plugged_in: point.pluggedIds.map((id, index) => id + ' = ' + point.plugged[index]), on_plan: point.places.length ? undefined : 'no', state})
}
const rowView = (row) =>
    filled({
        id: row.id,
        circuit: row.title || '(no name)',
        board: row.board,
        breaker: breakerOf(row),
        in_board: positionOf(row),
        cable: row.cable,
        placement: row.placement,
        status: row.feeder ? 'feeds a board' : row.status,
        tested_on: row.status === TESTED ? row.date : undefined,
        points: row.points.length,
        rooms: row.rooms,
        not_seen_yet: row.added || undefined,
        stayed_on: row.stayedOn || undefined,
        missing: missingSpecs(row),
        ask: noteTexts(row.asks),
        fix: noteTexts(row.fixes),
    })
const circuitView = (project, row) => ({
    ...rowView(row),
    points: row.points.map((point) => pointView(row, point)),
    ...filled({
        certain: row.check?.sure,
        settled_notes: notesOf(row.check, null, true).filter((note) => note.done).map((note) => note.text + ' (' + note.done + ')'),
        behind_differential: row.group ? text(row.group.label) || row.group.info || symbolName(typeOf(project.document, 'diff')) : 'none on this page',
        cable_problem: cableProblem(row),
        usual_cable: row.cable ? undefined : proposedCable(row),
        controls: controlsOf(project.document, row.node).map(({id, name}) => id + ' = ' + name),
        remarks: project.issues.filter((issue) => issue.nodeId === row.id || row.points.some((point) => point.id === issue.nodeId)).map((issue) => issue.level + ': ' + issue.msg),
    }),
})
const progressView = (project) => {
    const {tested, assumed, unknown, total} = testProgress(project.rows)
    return {tested, not_tested: assumed, unknown, total}
}
const jobView = (work, project, job) => job && filled({...jobText(work.t, job, new Map(project.rows.map((row) => [row.id, row]))), level: job.level, group: job.group, count: job.count, circuits: job.circuits?.slice(0, 40), article: job.article})
const REASONS = {partly: 'begun already, or something was added since: little is left', ask: 'the user wrote down a question about it', unknown: 'nobody knows yet what it feeds', points: 'it says something about the most points at once'}
const nextView = (project, afterId) => {
    const next = nextToTest(project.rows, afterId)
    return next ? filled({id: next.id, circuit: next.title, board: next.board, breaker: breakerOf(next), in_board: positionOf(next), why: REASONS[testReason(next)], ask: noteTexts(next.asks)}) : null
}
// a line is added to what is certain; a question or something to put right is a note of its own
const withNotes = (work, document, row, {certain, ask, fix}, by) => {
    const sure = text(document.checks?.[row.id]?.sure),
        line = text(certain)
    let next = line && !sure.split('\n').includes(line) ? withCheck(document, row.id, {sure: [sure, line].filter(Boolean).join('\n')}) : document
    for (const [kind, note] of [['ask', ask], ['fix', fix]]) if (text(note)) next = withNote(next, row.id, {kind, text: note, by: text(by) || undefined, date: work.today()})
    return next
}
const after = (project, id) => {
    const row = project.rows.find((candidate) => candidate.id === id)
    return row ? circuitView(project, row) : null
}

/** The day of a test: one that exists and is not still to come; today when none is given. */
const testDay = (date, work) => {
    if (!date) return work.today()
    const moment = new Date(date + 'T12:00:00Z')
    if (Number.isNaN(moment.getTime()) || moment.toISOString().slice(0, 10) !== date || date > work.today()) throw new Refused(`date: ${date} is no day until today`)
    return date
}
const calculationView = (made) =>
    made
        ? filled({
              cable_length_m: made.length ?? undefined,
              length_is_an_estimate: made.estimated,
              voltage_drop_percent: made.drop === undefined ? undefined : Math.round(made.drop * 10) / 10,
              voltage_drop_limit_percent: made.dropLimit,
              breaker_trips_at_the_end: made.trips === undefined ? undefined : made.trips ? 'yes' : 'not sure',
              longest_cable_m: made.maxLength,
              network_impedance_is_assumed: made.impedanceAssumed,
          })
        : 'not possible: the rating of the breaker or the section of the cable is not known'

const PROJECT = {project_id: {type: 'integer', description: 'The id from list_projects'}},
    CIRCUIT = {circuit: {type: 'string', description: 'The circuit: its id, letter or name (list_circuits)'}},
    NOTES = {certain: {type: 'string', description: 'What is certain now, in the words of the user; added to what is there'}, ask: {type: 'string', description: 'Something that is still to look up: a note of its own'}, fix: {type: 'string', description: 'Something that is still to put right in the house or the board: a note of its own'}}
const READ = {readOnlyHint: true, openWorldHint: false},
    WRITE = {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false}

export const circuitTools = [
    {
        name: 'get_overview',
        title: 'Where the project stands',
        description: 'Where a project stands before its inspection, as the page Overzicht shows it: how many circuits were tested, what is missing, every job that is left with the circuits it is about, and what is most useful to do next. Start here when the user goes on with an existing house.',
        input: {properties: {...PROJECT}, required: ['project_id']},
        annotations: READ,
        run({project_id: id}, work) {
            const project = work.project(id),
                {house, desk} = nextJobs(project.jobs, project.rows),
                {errors, warnings, open} = readiness(project.rows, project.issues, project.jobs)
            return {
                version: project.version,
                name: project.document.name,
                circuits: progressView(project),
                per_board: perBoard(project.rows.filter((row) => !row.feeder)).map(({board, rows}) => ({board, tested: rows.filter((row) => row.status === TESTED).length, total: rows.length})),
                without_cable_or_breaker: project.rows.filter(ROW_FILTERS.noCable).length,
                not_on_plan: unplacedNodes(project.document).length,
                controleer: {errors, warnings},
                open_jobs: open,
                next_in_the_house: jobView(work, project, house),
                next_at_the_desk: jobView(work, project, desk),
                next_to_test: nextView(project),
                jobs: project.jobs.map((job) => jobView(work, project, job)),
            }
        },
    },
    {
        name: 'check_project',
        title: 'Run Controleer',
        description: 'What Controleer says about a project after the AREI: every error, warning and remark with its article, the element and the circuit it is about. The same rules as in the editor. Run it after a change to see whether something is wrong now. not_applicable: rules that came after this installation was made; turned_off: rules the user does not want to hear about (inspection_rules).',
        input: {properties: {...PROJECT, level: {type: 'string', enum: ['error', 'warn', 'info'], description: 'Only from this level up'}, ...CIRCUIT}, required: ['project_id']},
        annotations: READ,
        run({project_id: id, level, circuit}, work) {
            const project = work.project(id),
                order = ['error', 'warn', 'info'],
                row = circuit && findCircuit(project, circuit),
                about = row && new Set([row.id, ...row.points.map((point) => point.id)]),
                issues = project.issues.filter((issue) => (!level || order.indexOf(issue.level) <= order.indexOf(level)) && (!about || about.has(issue.nodeId)))
            return {version: project.version, ...filled({not_applicable: rulesNotApplicable(project.document).filter((rule) => !rule.partial).map((rule) => rule.id), turned_off: work.user.disabledRules}), count: Object.fromEntries(order.map((name) => [name, issues.filter((issue) => issue.level === name).length])), issues: issues.map((issue) => filled({level: issue.level, rule: issue.rule, message: issue.msg, element: issue.nodeId, page: issue.pageName}))}
        },
    },
    {
        name: 'list_circuits',
        title: 'List the circuits',
        description: 'Every circuit with its board, breaker, cable, rooms, whether it was tested, and the notes. filter: to_test, tested, no_cable (breaker, cable or placement missing), to_ask (something to look up), to_fix. search: words that occur in its name, letter, board, rooms, points or notes.',
        input: {properties: {...PROJECT, board: {type: 'string', description: 'Only this board (the name of its page)'}, filter: {type: 'string', enum: ['all', 'to_test', 'tested', 'no_cable', 'to_ask', 'to_fix']}, search: {type: 'string'}}, required: ['project_id']},
        annotations: READ,
        run({project_id: id, board, filter = 'all', search = ''}, work) {
            const project = work.project(id),
                keep = ROW_FILTERS[{to_test: 'toTest', no_cable: 'noCable', to_ask: 'toAsk', to_fix: 'toFix'}[filter] || filter],
                rows = project.rows.filter((row) => keep(row) && matchesRow(row, search) && (!board || row.board.toLowerCase() === board.trim().toLowerCase()))
            return {version: project.version, tested: progressView(project), count: rows.length, circuits: rows.map(rowView)}
        },
    },
    {
        name: 'get_circuit',
        title: 'Read one circuit',
        description: 'Everything about one circuit: its points with their ids, rooms and whether they were seen going off, its breaker, cable and differential, the notes, what Controleer says about it, and an indicative calculation (voltage drop, and whether the breaker trips at the end of the cable).',
        input: {properties: {...PROJECT, ...CIRCUIT}, required: ['project_id', 'circuit']},
        annotations: READ,
        run({project_id: id, circuit}, work) {
            const project = work.project(id)
            const row = findCircuit(project, circuit)
            return {version: project.version, ...circuitView(project, row), calculation: calculationView(circuitCalculation(project.document, row.node))}
        },
    },
    {
        name: 'find_points',
        title: 'Find sockets, lamps and appliances',
        description: 'Sockets, lamps and appliances of the whole house by words (name, type, room, circuit), with the circuit they are on now. Also the symbols on the plans that belong to no circuit yet (kind: loose). Use it when the user says what lost its power, to find the ids for record_test, move_point or add_point.',
        input: {properties: {...PROJECT, search: {type: 'string', description: "Words such as 'keuken eiland' or 'usb'"}}, required: ['project_id', 'search']},
        annotations: READ,
        run({project_id: id, search}, work) {
            const project = work.project(id),
                words = search.toLowerCase().split(/\s+/).filter(Boolean),
                all = otherCandidates(project.document, project.rows, null).map((entry) => filled({id: entry.id, kind: entry.kind, name: entry.name || entry.typeName, type: entry.typeName, room: entry.room || entry.sheet, circuit: entry.circuit, circuit_id: entry.circuitId})),
                found = all.filter((entry) => words.every((word) => Object.values(entry).join(' ').toLowerCase().includes(word)))
            return {version: project.version, count: found.length, points: found.slice(0, 80)}
        },
    },
    {
        name: 'record_test',
        title: 'Record a test with a breaker off',
        description:
            "Records what the user saw with the breaker of a circuit off. off: the points that lost their power; stayed_on: the ones that kept it; everything_off: all points that are drawn on it went off; nothing_on_it: nothing went off (a spare breaker). Points of another circuit in `off` are refused: move them first (move_point). The circuit only counts as tested when every point was seen going off AND confirmed_by names the person who said so in this conversation; without it the taps are kept but it stays 'not tested'. Never fill in confirmed_by by yourself, and never record what the user did not say.",
        input: {
            properties: {
                ...PROJECT,
                ...CIRCUIT,
                off: {type: 'array', items: {type: 'string'}, description: 'Ids of points on this circuit (get_circuit)'},
                stayed_on: {type: 'array', items: {type: 'string'}},
                everything_off: {type: 'boolean'},
                nothing_on_it: {type: 'boolean'},
                confirmed_by: {type: 'string', description: 'The name of the person who tested it and said so'},
                date: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'The day of the test; today by default'},
                ...NOTES,
            },
            required: ['project_id', 'circuit'],
        },
        annotations: WRITE,
        run({project_id: id, circuit, off = [], stayed_on: on = [], everything_off: all, nothing_on_it: empty, confirmed_by: by, date, ...notes}, work) {
            const result = work.change(id, (document, project) => {
                const row = findCircuit(project, circuit),
                    ids = row.points.map((point) => point.id),
                    known = new Set(ids),
                    strange = [...off, ...on].filter((point) => !known.has(point))
                if (row.feeder) throw new Refused(`${row.title || row.id} only feeds a board: test the circuits behind it`)
                if (strange.length) {
                    const elsewhere = strange.map((point) => project.rows.find((other) => other.points.some((candidate) => candidate.id === point)))
                    throw new Refused(`not on ${row.title || row.id}: ${strange.map((point, index) => point + (elsewhere[index] ? ` (now on ${elsewhere[index].title || elsewhere[index].id})` : '')).join(', ')}. When it went off with this breaker, move it here first with move_point.`)
                }
                if (off.some((point) => on.includes(point))) throw new Refused('a point cannot be in both off and stayed_on')
                if (empty && ids.length) throw new Refused(`${ids.length} points are drawn on this circuit: take them off (remove_point) or move them before you say that nothing hangs on it`)
                if (!all && !empty && !off.length && !on.length && !Object.values(notes).some(Boolean)) throw new Refused('say what went off (off, or everything_off), what stayed on, or nothing_on_it')
                const check = row.check || {},
                    seen = new Set([...off, ...on]),
                    wentOff = all ? ids.filter((point) => !on.includes(point)) : [...[...(check.off || []), ...(check.known || [])].filter((point) => known.has(point) && !seen.has(point)), ...off],
                    stayedOn = [...(all ? [] : (check.on || []).filter((point) => known.has(point) && !seen.has(point))), ...on]
                const noted = withNotes(work, document, row, notes, by)
                if (!all && !empty && !off.length && !on.length) return {document: noted, circuitId: row.id}
                const told = text(by)
                return {
                    document: told
                        ? withTest(noted, row.id, {pointIds: ids, off: wentOff, on: stayedOn, empty: !!empty, date: testDay(date, work), by: told})
                        : withCheck(noted, row.id, {status: ASSUMED, off: wentOff, on: stayedOn, known: [], empty: false}),
                    circuitId: row.id,
                }
            })
            const view = after(result.after, result.circuitId),
                open = view.points.filter((point) => point.state === 'not seen')
            return {
                version: result.version,
                circuit: view,
                counts_as_tested: view.status === TESTED,
                ...(view.status === TESTED ? {} : {why_not: view.stayed_on ? 'something stayed on: it hangs on another circuit, move it there' : open.length ? open.length + ' point(s) were not seen yet' : 'nobody confirmed it: ask the user and give confirmed_by'}),
                tested: progressView(result.after),
                next_to_test: nextView(result.after, result.circuitId),
            }
        },
    },
    {
        name: 'confirm_circuit',
        title: 'The user is certain of a circuit',
        description: "The user says that what is drawn on a circuit is right, without a list of what went off (he tested it before, or wired it himself). It counts as tested from now on, for the points that are drawn on it now. Only when he said so himself in this conversation: confirmed_by is his name. certain: false takes a test back.",
        input: {properties: {...PROJECT, ...CIRCUIT, confirmed_by: {type: 'string'}, certain: {type: 'boolean', default: true}, date: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$'}}, required: ['project_id', 'circuit', 'confirmed_by']},
        annotations: WRITE,
        run({project_id: id, circuit, confirmed_by: by, certain = true, date}, work) {
            if (!text(by)) throw new Refused('confirmed_by: the name of the person who is certain of it')
            const result = work.change(id, (document, project) => {
                const row = findCircuit(project, circuit)
                if (row.feeder) throw new Refused(`${row.title || row.id} only feeds a board: test the circuits behind it`)
                return {document: certain ? withCertainty(document, row.id, {pointIds: row.points.map((point) => point.id), date: testDay(date, work), by: text(by)}) : withCheck(document, row.id, {status: ASSUMED, date: '', by: '', known: []}), circuitId: row.id}
            })
            return {version: result.version, circuit: after(result.after, result.circuitId), tested: progressView(result.after), next_to_test: nextView(result.after, result.circuitId)}
        },
    },
    {
        name: 'write_notes',
        title: 'Change the notes of a circuit',
        description: 'The notes of a circuit: certain (what is known), ask (still to look up) and fix (still to put right). Each ask or fix is a note of its own. done ticks off the notes with these words, when the user says that it is settled; it stays there for a look back. Notes that are there are the words of the user: do not rewrite them.',
        input: {properties: {...PROJECT, ...CIRCUIT, ...NOTES, by: {type: 'string', description: 'Whose note it is'}, done: {type: 'array', items: {type: 'string'}, description: 'Notes that are settled: enough words to recognise each'}}, required: ['project_id', 'circuit']},
        annotations: WRITE,
        run({project_id: id, circuit, done = [], by, ...notes}, work) {
            const result = work.change(id, (document, project) => {
                const row = findCircuit(project, circuit),
                    open = notesOf(row.check)
                const settled = done.map((words) => {
                    const found = open.filter((note) => text(words) && note.text.toLowerCase().includes(text(words).toLowerCase()))
                    if (found.length !== 1) throw new Refused(`${found.length ? 'more than one' : 'no'} open note on ${row.title || row.id} with "${words}". Open: ${noteTexts(open).join('; ') || 'none'}`)
                    return found[0].id
                })
                return {document: withNotes(work, settled.reduce((current, note) => withNoteChanged(current, row.id, note, {done: work.today()}), document), row, notes, by), circuitId: row.id}
            })
            return {version: result.version, circuit: after(result.after, result.circuitId)}
        },
    },
    {
        name: 'move_point',
        title: 'Move a point to another circuit',
        description: 'Moves a socket, lamp or appliance to the circuit it really hangs on, with everything behind it. Its place on the plan stays. The relay, switch or dimmer it hangs behind goes along when it serves nothing else; when others hang behind it too, only this point moves, and a lamp then comes behind a switch with a question mark.',
        input: {properties: {...PROJECT, point: {type: 'string', description: 'The id of the point (get_circuit, find_points)'}, to_circuit: {type: 'string', description: 'The circuit it hangs on: id, letter or name'}}, required: ['project_id', 'point', 'to_circuit']},
        annotations: WRITE,
        run({project_id: id, point, to_circuit: to}, work) {
            const result = work.change(id, (document, project) => {
                const row = findCircuit(project, to),
                    from = project.rows.find((candidate) => candidate.points.some((entry) => entry.id === point))
                if (!from) throw new Refused(`no point ${point}: a loose symbol of a plan is added with add_point (loose_symbol)`)
                if (from.id === row.id) throw new Refused('it is on that circuit already')
                if (row.feeder) throw new Refused(`${row.title || row.id} only feeds a board: choose a circuit behind it`)
                return {document: withMovedPoint(document, row.id, point), circuitId: row.id, fromId: from.id}
            })
            return {version: result.version, to: after(result.after, result.circuitId), from: after(result.after, result.fromId)}
        },
    },
    {
        name: 'split_point',
        title: 'Only some of them went off',
        description: 'A point that stands for several in one frame (count) of which only some went off, or something that is plugged into a socket but still works. count: how many of the point did go off; the others become a point of their own (its id is answered), next to it on the plan. plugged_in: the id of what is plugged in (get_circuit), which becomes a point of its own. Then record_test for each, and move_point for the one that hangs elsewhere.',
        input: {properties: {...PROJECT, point: {type: 'string'}, count: {type: 'integer', minimum: 1, maximum: 19}, plugged_in: {type: 'string'}}, required: ['project_id']},
        annotations: WRITE,
        run({project_id: id, point, count, plugged_in: plugged}, work) {
            if (!plugged === !(point && count)) throw new Refused('give either point with count, or plugged_in')
            const result = work.change(id, (document, project) => {
                const row = project.rows.find((candidate) => candidate.points.some((entry) => (plugged ? entry.pluggedIds.includes(plugged) : entry.id === point)))
                if (!row) throw new Refused(`no such point: ${plugged || point} (get_circuit)`)
                if (plugged) {
                    const next = withUnplugged(document, row.id, plugged)
                    if (next === document) throw new Refused('this cannot hang on a circuit by itself: use edit_schema')
                    return {document: next, circuitId: row.id, made: plugged}
                }
                const split = withSplitPoint(document, point, count)
                if (!split) throw new Refused(`${point} stands for ${row.points.find((entry) => entry.id === point).count}: count has to be less than that`)
                return {document: split.project, circuitId: row.id, made: split.id}
            })
            return {version: result.version, others: result.made, circuit: after(result.after, result.circuitId)}
        },
    },
    {
        name: 'add_point',
        title: 'Add a point to a circuit',
        description: "Something that hangs on this circuit but was not drawn on it: a loose symbol of a plan (loose_symbol: its id from find_points), or something new (kind: 'socket', 'light', or the key of an appliance such as 'koelkast' or 'oven' from list_symbols). A lamp comes behind a switch or relay of the circuit (behind: its id from get_circuit, controls); when it is not known what switches it, behind a switch with a question mark.",
        input: {properties: {...PROJECT, ...CIRCUIT, loose_symbol: {type: 'string'}, kind: {type: 'string'}, name: {type: 'string', description: 'Where or what it is, in the words of the user'}, count: {type: 'integer', minimum: 1, maximum: 20, description: 'How many in one frame, or lamps on one switch'}, behind: {type: 'string'}}, required: ['project_id', 'circuit']},
        annotations: WRITE,
        run({project_id: id, circuit, loose_symbol: loose, kind, name = '', count, behind}, work) {
            if (!loose === !kind) throw new Refused('give either loose_symbol or kind')
            const result = work.change(id, (document, project) => {
                const row = findCircuit(project, circuit)
                if (behind && !controlsOf(document, row.node).some((control) => control.id === behind)) throw new Refused(`${behind} is no switch or relay of ${row.title || row.id}`)
                let made
                if (loose) {
                    const candidate = otherCandidates(document, project.rows, row.id).find((entry) => entry.kind === 'loose' && entry.id === loose)
                    if (!candidate) throw new Refused(`${loose} is no loose symbol of a plan (find_points)`)
                    made = withLoosePoint(document, row.id, loose)
                } else {
                    const type = typeOfNew(document, kind),
                        symbol = allTypes(document).find((entry) => entry.k === type)
                    if (!symbol || !(['kring', 'schakelaar'].some((parent) => (symbol.parents || []).includes(parent)))) throw new Refused(`"${kind}" cannot hang on a circuit: use socket, light, or a key of list_symbols (where: one_wire)`)
                    made = withNewPoint(document, row.id, type, name, behind || null)
                }
                const properties = filled({aantal: count > 1 ? count : undefined})
                return {
                    document: {...made.project, een: made.project.een.map((page) => ({...page, tree: updateNode(page.tree, made.id, (node) => ({...node, ...(loose && name ? {label: name.trim()} : {}), ...(Object.keys(properties).length ? {p: {...node.p, ...properties}} : {})}))}))},
                    circuitId: row.id,
                    pointId: made.id,
                }
            })
            return {version: result.version, point: result.pointId, circuit: after(result.after, result.circuitId)}
        },
    },
    {
        name: 'remove_point',
        title: 'Take a point off its circuit',
        description: 'Takes a point off its circuit, for something that kept its power while it is not known where it does hang, or that does not exist. Its symbol stays on the plan as a loose one (until it gets a circuit with add_point); delete that with edit_plan.',
        input: {properties: {...PROJECT, point: {type: 'string'}}, required: ['project_id', 'point']},
        annotations: {...WRITE, destructiveHint: true},
        run({project_id: id, point}, work) {
            const result = work.change(id, (document, project) => {
                const row = project.rows.find((candidate) => candidate.points.some((entry) => entry.id === point))
                if (!row) throw new Refused(`no point ${point} on a circuit`)
                const node = findNode([row.node], point)
                if (node.children.length) throw new Refused(`something hangs behind it (${node.children.map((child) => child.label || child.type).join(', ')}): use edit_schema`)
                return {document: withoutPoint(document, point), circuitId: row.id}
            })
            return {version: result.version, circuit: after(result.after, result.circuitId)}
        },
    },
    {
        name: 'update_circuits',
        title: 'Fill in breaker, cable or name',
        description: "The name, letter, breaker ('C20'), poles, cable ('XVB Cca 3G2,5'), placement, conduit or length of one or many circuits at once, and where the breaker sits in the board (row from the top, place from the left; one circuit at a time). Only what the user knows or read: the cable that usually goes with a breaker (usual_cable of get_circuit) is a proposal, never fill it in without asking. A name and a letter go to one circuit at a time.",
        input: {
            properties: {
                ...PROJECT,
                circuits: {type: 'array', minItems: 1, items: {type: 'string'}, description: 'Ids, letters or names'},
                name: {type: 'string'},
                letter: {type: 'string', maxLength: 10},
                breaker: {type: 'string', description: "Curve and rating, e.g. 'C20'; 'none' for a circuit without a breaker of its own"},
                poles: {type: 'integer', enum: [1, 2, 3, 4]},
                cable: {type: 'string'},
                placement: {type: 'string', enum: CABLE_PLACEMENTS},
                conduit: {type: 'boolean', description: 'In a tube'},
                length: {type: 'number', exclusiveMinimum: 0, description: 'm'},
                row: {type: 'integer', minimum: 1, maximum: 99, description: 'The row of its breaker in the board, from the top'},
                place: {type: 'integer', minimum: 1, maximum: 99, description: 'Its place on that row, from the left'},
            },
            required: ['project_id', 'circuits'],
        },
        annotations: WRITE,
        run({project_id: id, circuits, name, letter, breaker, poles, cable, placement, conduit, length, row: rail, place}, work) {
            const single = [name, letter, rail, place].some((value) => value !== undefined)
            if (single && circuits.length > 1) throw new Refused('a name, a letter or a place in the board goes to one circuit at a time')
            const rating = breaker === undefined ? {} : text(breaker).toLowerCase() === 'none' ? {bescherming: 'geen'} : readBreaker(breaker) && {bescherming: 'automatisch', ...readBreaker(breaker)}
            if (!rating) throw new Refused(`"${breaker}" is no breaker: give its curve and rating, such as C20`)
            const result = work.change(id, (document, project) => {
                const rows = circuits.map((circuit) => findCircuit(project, circuit)),
                    patch = {...rating, ...(name !== undefined ? {tekst: text(name)} : {}), ...(poles ? {polen: poles} : {}), ...(cable !== undefined ? {kabel: text(cable)} : {}), ...(placement !== undefined ? {plaatsing: placement} : {}), ...(conduit !== undefined ? {inbuis: conduit} : {}), ...(length ? {lengte: length} : {}), ...(rail ? {rij: rail} : {}), ...(place ? {plaats: place} : {})}
                if ((rail || place) && rows[0].inBoard) throw new Refused(`this circuit has a place on the page Kasten (${rows[0].inBoard.cabinet.name}): move its device there, edit_cabinets {op: 'move', device: '${rows[0].inBoard.device.id}', row, module}`)
                if (letter && project.rows.some((row) => row.id !== rows[0].id && row.letter.toUpperCase() === letter.trim().toUpperCase())) throw new Refused(`letter ${letter} is taken already`)
                // (a circuit that is protected by a differential keeps it: only its rating changes)
                const changed = withCircuitProperties(document, rows.map((row) => row.id), (circuitId) => {
                    const own = rows.find((row) => row.id === circuitId).node.p?.bescherming
                    return rating.bescherming === 'automatisch' && own && own !== 'geen' ? {...patch, bescherming: own} : patch
                })
                return {document: letter === undefined ? changed : {...changed, een: changed.een.map((page) => ({...page, tree: updateNode(page.tree, rows[0].id, (node) => ({...node, label: letter.trim().toUpperCase()}))}))}, ids: rows.map((row) => row.id)}
            })
            return {version: result.version, circuits: result.ids.map((circuit) => rowView(result.after.rows.find((row) => row.id === circuit)))}
        },
    },
    {
        name: 'list_differentials',
        title: 'List the differentials',
        description: 'Every differential of the boards: rating, sensitivity (mA), type, poles and how many circuits are behind it. What is empty is still to read from the device itself.',
        input: {properties: {...PROJECT}, required: ['project_id']},
        annotations: READ,
        run({project_id: id}, work) {
            const project = work.project(id)
            return {version: project.version, differentials: differentialRows(project.document).map((row) => ({id: row.id, name: row.name, board: row.board, kind: {diff: 'on a board', main: 'main', circuit: 'of one circuit'}[row.kind], amp: row.amp, milliamps: row.delta, type: row.diffType, poles: row.poles, circuits: row.circuits}))}
        },
    },
    {
        name: 'update_differential',
        title: 'Fill in a differential',
        description: 'The rating (A), sensitivity (mA), type (A, AC, B, F) and poles of a differential, as they are on the device itself.',
        input: {properties: {...PROJECT, differential: {type: 'string', description: 'Its id (list_differentials)'}, amp: {type: 'integer', minimum: 1, maximum: 1000}, milliamps: {type: 'integer', minimum: 1, maximum: 3000}, type: {type: 'string', enum: ['A', 'AC', 'B', 'F']}, poles: {type: 'integer', enum: [2, 3, 4]}}, required: ['project_id', 'differential']},
        annotations: WRITE,
        run({project_id: id, differential, amp, milliamps, type, poles}, work) {
            const result = work.change(id, (document) => {
                if (!differentialRows(document).some((row) => row.id === differential)) throw new Refused(`no differential ${differential} (list_differentials)`)
                return withDifferential(document, differential, filled({amp, delta: milliamps, diffType: type, polen: poles}))
            })
            const row = differentialRows(result.after.document).find((entry) => entry.id === differential)
            return {version: result.version, differential: {id: row.id, amp: row.amp, milliamps: row.delta, type: row.diffType, poles: row.poles}}
        },
    },
]
export {filled, PROJECT, READ, text, WRITE}
