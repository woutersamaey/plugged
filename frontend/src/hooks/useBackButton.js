// SPDX-License-Identifier: AGPL-3.0-only
// The back button of the browser (and the swipe back of a phone). Every screen somebody goes to is a step in the history of the browser, and so is a
// window that opens over it: back closes the window, or goes to the screen before. The entry of the browser holds {place, layers}: where the user is
// (one part per component that has places of its own) and how many windows are open there.
//
// Nothing is written while something changes: a moment later `settle` compares what the page shows with the entry of the browser. So a window that
// closes because the user chose something in it, and the screen that choice leads to, are one step.
import {useEffect, useRef} from 'react'

/** The project of the part 'app' until the first one is there: what happens until then is no step of the user. */
export const LOADING = 'loading'
const parts = new Map() // name → {step, value, restore}
let layers = [], // the open windows, the last one on top: {close}
    waiting = null, // the place gone back to: its parts are given to the components that still have to appear
    travelling = false, // on the way to an entry: the next popstate says that we are there
    timer = 0,
    settled = false // the entry of the browser is one of this page, not of the one that was loaded before
// where this tab was before the page was loaded again, or before somebody came back to it from another site; typing the address starts afresh
const arrival = globalThis.performance?.getEntriesByType?.('navigation')[0]?.type,
    remembered = arrival === 'reload' || arrival === 'back_forward' ? globalThis.history?.state?.plugged?.place : undefined

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const entry = () => history.state?.plugged
const write = (method, place, depth) => {
    try {
        history[method]({...history.state, plugged: {place, layers: depth}}, '')
        return true
    } catch {
        // Safari allows a limited number of entries in a short time: this step is not kept then
        return false
    }
}
const stepsOf = (place) => Object.fromEntries(Object.entries(place).map(([name, {step}]) => [name, step]))

const settle = () => {
    timer = 0
    if (travelling || !parts.size) return
    const shown = Object.fromEntries([...parts].map(([name, {step, value}]) => [name, {step, value}]))
    // a page that is still loading: its part comes in a moment
    if (waiting && same(waiting.app?.step, shown.app?.step)) for (const name of Object.keys(waiting)) shown[name] ??= waiting[name]
    else waiting = null
    const was = entry()
    if (!was || !settled) {
        settled = true
        write('replaceState', shown, 0)
    }
    else if (!same(was.place, shown)) {
        const [before, after] = [stepsOf(was.place), stepsOf(shown)],
            // the project that is open now, or a page that only now says where it is: no step of the user
            arrived = before.app?.project !== after.app?.project || after.app?.project === LOADING || (same(before.app, after.app) && Object.keys(after).some((name) => !(name in before)))
        if (same(before, after)) write('replaceState', shown, was.layers)
        // from a window to another screen: the entry of the window becomes that screen
        else write(arrived || was.layers ? 'replaceState' : 'pushState', shown, 0)
    }
    let depth = entry()?.layers ?? 0
    if (layers.length < depth) {
        // closed with its own button: the browser goes back along
        travelling = true
        history.go(layers.length - depth)
        return
    }
    while (depth < layers.length && write('pushState', shown, depth + 1)) depth++
}
const later = () => {
    clearTimeout(timer)
    timer = setTimeout(settle, 0)
}

const onPopState = (event) => {
    const to = event.state?.plugged
    const arrived = travelling
    travelling = false
    if (arrived || !to) return later()
    if (to.layers > layers.length) {
        // a window that was closed does not open again (forward): on to the screen under it
        clearTimeout(timer)
        return history.back()
    }
    for (const layer of layers.slice(to.layers).reverse()) layer.close()
    waiting = {...to.place}
    for (const [name, part] of parts)
        if (name in to.place) {
            delete waiting[name]
            if (!same(to.place[name], {step: part.step, value: part.value})) part.restore({...to.place[name].value, ...to.place[name].step})
        }
    // (the first part is what the others belong to)
    waiting.app = to.place.app
    later()
}
globalThis.addEventListener?.('popstate', onPopState)

/** Where this tab was when the page was loaded again ({project, tab, ...} of the part `name`), or undefined. The other parts get their place back when they appear. */
export const placeBeforeReload = (name) => {
    const part = remembered?.[name]
    return part && {...part.value, ...part.step}
}
export const goOnWhereItWas = () => (waiting = remembered ? {...remembered} : null)

/**
 * A component that has places of its own. step: what makes a new place ({tab: 1}): back returns to the one before; value: what goes along with it
 * (which sheet), without being a step. restore({...value, ...step}) shows a place again.
 */
export const useHistoryPart = (name, step, value, restore) => {
    const latest = useRef(restore)
    latest.current = restore
    useEffect(() => {
        const fresh = !parts.has(name)
        parts.set(name, {step, value, restore: (place) => latest.current(place)})
        if (fresh && name !== 'app' && waiting?.[name]) {
            const {step: wantedStep, value: wantedValue} = waiting[name]
            delete waiting[name]
            if (!same([wantedStep, wantedValue], [step, value])) latest.current({...wantedValue, ...wantedStep})
        }
        later()
    }, [name, JSON.stringify([step, value])])
    useEffect(
        () => () => {
            parts.delete(name)
            later()
        },
        [name],
    )
}

/** A window over the page (while `open`): back closes it. Without a way to close it, back does nothing. */
export const useBackCloses = (close, open = true) => {
    const latest = useRef(close)
    latest.current = close
    useEffect(() => {
        if (!open) return
        const layer = {close: () => latest.current?.()}
        layers = [...layers, layer]
        later()
        return () => {
            layers = layers.filter((other) => other !== layer)
            later()
        }
    }, [open])
}
