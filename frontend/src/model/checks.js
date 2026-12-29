// SPDX-License-Identifier: AGPL-3.0-only
// What is known for certain about the circuits of an existing house: which ones were tested by switching their breaker off, and what is still to
// look up or to put right. Kept in the project (project.checks, by the id of the circuit), so everybody who works on it sees the same. Pure.
//
// project.checks[id] = {status: 'tested' | 'assumed' | 'unknown', date: '2026-12-28', by, sure, notes, off: [ids], on: [ids], known: [ids], empty: true}
//   sure: what is certain, in the words of the user
//   notes: [{id, kind: 'ask' | 'fix', text, by, date, done}]: what is still to look up (ask) or to put right (fix); done: the day it was ticked off
//   off / on: the elements that lost their power with the breaker off, and the ones that kept it; empty: nothing went off (a spare breaker)
//   known: what was drawn on the circuit when somebody said, without a test, that it is right
import {flatten, newId} from './tree.js'

export const TESTED = 'tested',
    ASSUMED = 'assumed',
    UNKNOWN_CIRCUIT = 'unknown'
export const CHECK_STATUSES = [TESTED, ASSUMED, UNKNOWN_CIRCUIT]
const TEXTS = ['sure']
/** The kinds of notes: to look up in the house, and to put right in the house or the board. */
export const NOTE_KINDS = ['ask', 'fix']

export const checkOf = (project, circuitId) => project.checks?.[circuitId] || null

const isBlank = (value) => value == null || value === '' || value === false || (Array.isArray(value) && !value.length)

/** The project with what is known about a circuit changed by `patch`; an empty value takes the key out, nothing left takes the circuit out. */
export const withCheck = (project, circuitId, patch) => {
    const next = Object.fromEntries(Object.entries({...checkOf(project, circuitId), ...patch}).filter(([, value]) => !isBlank(value))),
        checks = {...project.checks}
    if (Object.keys(next).length) checks[circuitId] = next
    else delete checks[circuitId]
    return {...project, checks}
}

/**
 * What the drawing says about a circuit nobody tested: `assumed` when something is drawn on it, `unknown` when it is empty or only holds a
 * question. Never `tested`: that takes somebody who says so.
 */
const statusFromDrawing = (circuit) =>
    flatten(circuit.children).some((node) => node.type !== 'vrij' && node.type !== 'leeg') && !String(circuit.p?.tekst || '').trim().startsWith('?') ? ASSUMED : UNKNOWN_CIRCUIT

/**
 * {status, date, by, added, on} of a circuit. `added`: how many of its points (ids) came after the test, so were not seen going off; `on`: how
 * many of the points still on it kept their power. A test that saw something stay on, or that says nothing about a point that is on it now, is
 * no proof: the circuit counts as assumed until that point was seen too. What was seen stays kept, so only the new point is left to test.
 */
export const circuitStatus = (project, circuit, pointIds) => {
    const check = checkOf(project, circuit.id),
        status = CHECK_STATUSES.includes(check?.status) ? check.status : statusFromDrawing(circuit),
        ids = new Set(pointIds),
        seen = new Set([...(check?.off || []), ...(check?.on || []), ...(check?.known || [])]),
        on = (check?.on || []).filter((id) => ids.has(id)).length,
        // a test without a list of what went off (told by the user, or brought along from elsewhere) covers what is drawn
        // what was seen going off hangs on another circuit now: nothing is known about what is left
        moved = status === TESTED && seen.size > 0 && !check.empty && !pointIds.length,
        added = status === TESTED && (seen.size || check.empty) ? pointIds.filter((id) => !seen.has(id)).length : 0
    if (moved) return {status: statusFromDrawing(circuit), date: '', by: '', added: 0, on: 0}
    return {status: status === TESTED && (on > 0 || added > 0) ? ASSUMED : status, date: check?.date || '', by: check?.by || '', added, on}
}

// before the notes were things of their own they were a text each, a line per note
const fromTexts = (check) => NOTE_KINDS.flatMap((kind) => String(check?.[kind] || '').split('\n').map((line) => line.trim()).filter(Boolean).map((text, index) => ({id: kind + '-' + (index + 1), kind, text})))
/** The notes of a check: those of one kind, or all; without the ones that are ticked off unless `done` is true. */
export const notesOf = (check, kind = null, done = false) => [...fromTexts(check), ...(check?.notes || [])].filter((note) => (!kind || note.kind === kind) && (done || !note.done))
const withNotes = (project, circuitId, change) => withCheck(project, circuitId, {ask: '', fix: '', notes: change(notesOf(checkOf(project, circuitId), null, true))})
/** A note more: {kind, text, by, date}. The same open note twice is one. */
export const withNote = (project, circuitId, {kind, text, by, date}) => {
    const clean = String(text || '').trim()
    if (!clean || notesOf(checkOf(project, circuitId), kind).some((note) => note.text === clean)) return project
    return withNotes(project, circuitId, (notes) => [...notes, {id: newId(), kind, text: clean, ...(by ? {by} : {}), ...(date ? {date} : {})}])
}
/** A note changed by `patch` ({done: a day or '', text}); an empty text takes it away. */
export const withNoteChanged = (project, circuitId, noteId, patch) =>
    withNotes(project, circuitId, (notes) =>
        notes.flatMap((note) => {
            if (note.id !== noteId) return [note]
            const {done, ...rest} = {...note, ...patch}
            return String(rest.text || '').trim() ? [{...rest, text: rest.text.trim(), ...(done ? {done} : {})}] : []
        }),
    )
/** Every open note of a kind: [{id (of the circuit), text}]. */
export const openNotes = (project, kind) => Object.entries(project.checks || {}).flatMap(([id, check]) => notesOf(check, kind).map(({text}) => ({id, text})))

/** Somebody is sure of this circuit without testing it now: what is drawn on it (`pointIds`) is right. */
export const withCertainty = (project, circuitId, {pointIds, date, by}) => withCheck(project, circuitId, {status: TESTED, date, by, off: [], on: [], known: pointIds, empty: !pointIds.length})

/**
 * The end of a test: `off` went dark, `on` kept its power. Everything seen and nothing stayed on, or nothing hangs on it (`empty`): tested.
 * Otherwise it is kept as far as it got. `texts`: {sure} as it is now.
 */
export const withTest = (project, circuitId, {pointIds, off = [], on = [], empty = false, texts = {}, date, by}) => {
    const drawn = new Set(pointIds),
        wentOff = off.filter((id) => drawn.has(id)),
        stayedOn = on.filter((id) => drawn.has(id)),
        complete = empty ? !pointIds.length : !stayedOn.length && wentOff.length === pointIds.length && pointIds.length > 0
    return withCheck(project, circuitId, {
        status: complete ? TESTED : ASSUMED,
        date,
        by,
        off: wentOff,
        on: stayedOn,
        known: [],
        empty,
        ...Object.fromEntries(TEXTS.filter((key) => key in texts).map((key) => [key, String(texts[key] || '').trim()])),
    })
}

/** The checks without those of circuits that are gone. The same object when there are none. */
export const withoutGoneChecks = (project) => {
    if (!project.checks) return project
    const circuits = new Set(project.een.flatMap((page) => flatten(page.tree)).filter((node) => node.type === 'kring').map((node) => node.id)),
        kept = Object.entries(project.checks).filter(([id]) => circuits.has(id))
    return kept.length === Object.keys(project.checks).length ? project : {...project, checks: Object.fromEntries(kept)}
}
