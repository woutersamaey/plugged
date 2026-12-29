// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect, useLayoutEffect, useRef} from 'react'
import {ZOOM_LEVELS} from './ZoomControls.jsx'

const FORM_ELEMENTS = /INPUT|TEXTAREA|SELECT|BUTTON/
// a pointer that moves less than this (px) is a click, not a drag
const DRAG_THRESHOLD = 4

// a finger is less steady than a mouse: this far (px) it still taps
const TAP_THRESHOLD = 9
const [MIN_ZOOM, MAX_ZOOM] = [ZOOM_LEVELS[0], ZOOM_LEVELS.at(-1)]
// letting go while moving: the drawing glides on, this much slower every frame (1/60 s), until it hardly moves (px per frame)
const GLIDE = 0.94,
    STILL = 0.4

/** Moves the drawing in its pane; what the pane cannot take (it is as high as the drawing), the page takes. */
export const scrollBy = (element, dx, dy) => {
    const before = element.scrollTop
    element.scrollLeft += dx
    element.scrollTop += dy
    const rest = dy - (element.scrollTop - before)
    if (Math.abs(rest) >= 1) window.scrollBy?.(0, rest)
}

/**
 * Scroll container that can also be panned by dragging.
 * alwaysPan: plain left-drag pans (use where the content has no drag interactions).
 * otherwise: pan with the middle mouse button or Space + left-drag, so drawing tools keep working.
 * rightPan: also pan while holding the right mouse button (a plain right click still reaches the content).
 * On a touch screen two fingers pan and pinch: the drawing follows them, and when they are lifted `onZoom` gets the zoom they left. One finger moves the
 * drawing where `onePan(event)` answers true (the content takes no drag there); a tap always reaches the content. With `onePan` the browser itself does
 * nothing with fingers on the drawing: its own pinch would make the whole page larger than the screen.
 */
export default function ZoomPane({zoom, always: alwaysPan = false, rightPan = false, onZoom, onePan, style, children}) {
    const container = useRef(null),
        // the fingers on the pane (pointerId -> position) and what they do: a two-finger gesture, or one finger that moves the drawing
        touches = useRef(new Map()),
        gesture = useRef(null),
        panning = useRef(null),
        glide = useRef(0),
        // where the zoom of a pinch has to keep its point: {x, y} as a fraction of the content, {left, top} in the pane
        anchor = useRef(null),
        latest = useRef({zoom, onZoom, onePan}),
        drag = useRef(null),
        spaceHeld = useRef(false),
        swallowClick = useRef(false),
        suppressContextMenu = useRef(false),
        canPan = zoom > 1
    latest.current = {zoom, onZoom, onePan}
    // Listened to on the window before anything else (capture), so while fingers move the map the drawing does not get their moves (no wall, no
    // dragged symbol, no selection box), nor the click when they are lifted
    useEffect(() => {
        const middle = () => {
            const [a, b] = [...touches.current.values()]
            return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y)}
        }
        const stopGlide = () => cancelAnimationFrame(glide.current)
        const swallow = () => {
            swallowClick.current = true
            clearTimeout(swallow.timer)
        }
        // the click of the finger that is lifted last must not reach the drawing either
        const release = () => (swallow.timer = setTimeout(() => (swallowClick.current = false), 350))
        const onDown = (event) => {
            const element = container.current
            if (event.pointerType !== 'touch' || !element?.contains(event.target)) return
            stopGlide()
            touches.current.set(event.pointerId, {x: event.clientX, y: event.clientY})
            if (touches.current.size === 1) {
                const {onePan: mayPan} = latest.current
                if (mayPan?.(event) && !FORM_ELEMENTS.test(event.target.tagName ?? '')) panning.current = {id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, at: event.timeStamp, vx: 0, vy: 0}
                return
            }
            if (touches.current.size !== 2) return
            event.stopPropagation()
            panning.current = null
            const at = middle(),
                box = element.getBoundingClientRect()
            // the point of the drawing between the fingers (px from its corner)
            gesture.current = {start: at, px: element.scrollLeft + at.x - box.left, py: element.scrollTop + at.y - box.top, scrollLeft: element.scrollLeft, scrollTop: element.scrollTop, box, zoom: latest.current.zoom, factor: 1, at}
            swallow()
        }
        const onMove = (event) => {
            if (!touches.current.has(event.pointerId)) return
            touches.current.set(event.pointerId, {x: event.clientX, y: event.clientY})
            const element = container.current,
                one = panning.current,
                two = gesture.current
            if (!element) return
            if (one && one.id === event.pointerId) {
                const dx = event.clientX - one.x,
                    dy = event.clientY - one.y
                if (!one.moved && Math.hypot(dx, dy) < TAP_THRESHOLD) return
                one.moved = true
                event.stopPropagation()
                swallow()
                scrollBy(element, -dx, -dy)
                // the speed of the last moves, in px per frame
                const frames = Math.max(1, (event.timeStamp - one.at) / 16.7)
                Object.assign(one, {x: event.clientX, y: event.clientY, at: event.timeStamp, vx: 0.6 * (dx / frames) + 0.4 * one.vx, vy: 0.6 * (dy / frames) + 0.4 * one.vy})
                return
            }
            if (!two || touches.current.size < 2) return
            event.stopPropagation()
            const at = middle(),
                factor = latest.current.onZoom && two.start.distance ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, two.zoom * (at.distance / two.start.distance))) / two.zoom : 1
            Object.assign(two, {at, factor})
            // drawn larger or smaller as it is; worked out again when the fingers are lifted
            const content = element.firstElementChild
            if (!content) return
            content.style.transformOrigin = '0 0'
            content.style.transform = `translate(${two.scrollLeft + at.x - two.box.left - two.px * factor}px, ${two.scrollTop + at.y - two.box.top - two.py * factor}px) scale(${factor})`
        }
        const onUp = (event) => {
            if (!touches.current.delete(event.pointerId)) return
            const element = container.current,
                one = panning.current,
                two = gesture.current
            if (one?.id === event.pointerId) {
                panning.current = null
                if (!one.moved || !element) return
                release()
                // held still before it was lifted: no glide
                let {vx, vy} = event.timeStamp - one.at > 80 ? {vx: 0, vy: 0} : one
                const step = () => {
                    if (Math.hypot(vx, vy) < STILL) return
                    scrollBy(element, -vx, -vy)
                    vx *= GLIDE
                    vy *= GLIDE
                    glide.current = requestAnimationFrame(step)
                }
                glide.current = requestAnimationFrame(step)
                return
            }
            if (!two || touches.current.size >= 2) return
            gesture.current = null
            release()
            const content = element?.firstElementChild
            if (!content) return
            const {width, height} = {width: content.offsetWidth || 1, height: content.offsetHeight || 1},
                left = two.at.x - two.box.left,
                top = two.at.y - two.box.top,
                level = Math.round(two.zoom * two.factor * 100) / 100
            anchor.current = {x: two.px / width, y: two.py / height, left, top}
            if (level !== latest.current.zoom && latest.current.onZoom) return latest.current.onZoom(level)
            keepAnchor.current()
        }
        addEventListener('pointerdown', onDown, true)
        addEventListener('pointermove', onMove, true)
        addEventListener('pointerup', onUp, true)
        addEventListener('pointercancel', onUp, true)
        return () => {
            stopGlide()
            clearTimeout(swallow.timer)
            removeEventListener('pointerdown', onDown, true)
            removeEventListener('pointermove', onMove, true)
            removeEventListener('pointerup', onUp, true)
            removeEventListener('pointercancel', onUp, true)
        }
    }, [])
    // after a pinch: the drawing has its new size, and the point between the fingers stays where it was
    const keepAnchor = useRef(null)
    keepAnchor.current = () => {
        const element = container.current,
            point = anchor.current,
            content = element?.firstElementChild
        if (!content || !point) return
        anchor.current = null
        content.style.transform = ''
        element.scrollLeft = point.x * content.offsetWidth - point.left
        element.scrollTop = point.y * content.offsetHeight - point.top
    }
    useLayoutEffect(() => keepAnchor.current(), [zoom])
    useEffect(() => {
        const onKeyDown = (event) => {
            if (event.code === 'Space' && !FORM_ELEMENTS.test(event.target.tagName ?? '')) spaceHeld.current = true
        }
        const onKeyUp = (event) => {
            if (event.code === 'Space') spaceHeld.current = false
        }
        addEventListener('keydown', onKeyDown)
        addEventListener('keyup', onKeyUp)
        return () => {
            removeEventListener('keydown', onKeyDown)
            removeEventListener('keyup', onKeyUp)
        }
    }, [])
    const onPointerDown = (event) => {
        const element = container.current
        // (a finger: see above)
        if (!canPan || !element || (event.pointerType === 'touch' && onePan) || FORM_ELEMENTS.test(event.target.tagName ?? '')) return
        const middleButton = event.button === 1,
            rightButton = event.button === 2 && rightPan,
            leftButton = event.button === 0 && (alwaysPan || spaceHeld.current)
        if (!middleButton && !rightButton && !leftButton) return
        if (!alwaysPan || middleButton || rightButton) {
            event.preventDefault()
            event.stopPropagation() // keep drawing tools from starting
        }
        drag.current = {x: event.clientX, y: event.clientY, scrollLeft: element.scrollLeft, scrollTop: element.scrollTop, moved: false}
        const onMove = (moveEvent) => {
            const current = drag.current
            if (!current) return
            const dx = moveEvent.clientX - current.x,
                dy = moveEvent.clientY - current.y
            if (!current.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
            current.moved = true
            element.style.cursor = 'grabbing'
            element.style.userSelect = 'none'
            element.scrollLeft = current.scrollLeft - dx
            element.scrollTop = current.scrollTop - dy
        }
        const onUp = () => {
            removeEventListener('pointermove', onMove)
            removeEventListener('pointerup', onUp)
            removeEventListener('pointercancel', onUp)
            if (drag.current?.moved) {
                swallowClick.current = true // a drag must not count as a click underneath
                setTimeout(() => (swallowClick.current = false), 0)
                suppressContextMenu.current = true // ...nor open/handle a context menu when the right button is released
                setTimeout(() => (suppressContextMenu.current = false), 100)
            }
            drag.current = null
            element.style.cursor = alwaysPan ? 'grab' : ''
            element.style.userSelect = ''
        }
        addEventListener('pointermove', onMove)
        addEventListener('pointerup', onUp)
        addEventListener('pointercancel', onUp)
    }
    return (
        <div
            ref={container}
            className="zoomscroll"
            style={{overflow: 'auto', maxHeight: canPan ? '82vh' : 'none', ...(alwaysPan && canPan ? {cursor: 'grab'} : null), ...(onePan ? {touchAction: 'none'} : null), ...style}}
            onPointerDownCapture={onPointerDown}
            onClickCapture={(event) => {
                if (swallowClick.current) event.stopPropagation()
            }}
            onContextMenuCapture={(event) => {
                if (rightPan && (suppressContextMenu.current || drag.current?.moved)) {
                    event.preventDefault()
                    event.stopPropagation()
                }
            }}
            onAuxClick={(event) => event.preventDefault()}
        >
            {children}
        </div>
    )
}
