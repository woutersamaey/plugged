// SPDX-License-Identifier: AGPL-3.0-only
// The front of a board on the screen: a click chooses a device or one of its outputs, and what belongs to it stays lit while the rest fades. While editing
// a device is dragged to another place (with the mouse or a finger) or moved with the arrow keys, and a click on a free place puts something there.
import {useMemo, useRef, useState} from 'react'
import {useTranslation} from '../../i18n/I18nProvider.jsx'
import {countedPlace, deviceWidth, modulesOf, nearestPlace} from '../../model/cabinets.js'
import {deviceView, relatedTo} from '../../model/cabinetView.js'
import CabinetDrawing, {ABOVE, COVER, DEVICE_HEIGHT, DeviceDrawing, drawingSize, MARGIN, MODULE, PITCH, placeAt, xOf} from './CabinetDrawing.jsx'

// a pointer that moves less than this (px) is a click
const DRAG_FROM = 6

/**
 * part: {from, to} shows only those modules; hits: a Set of ids (device, 'device:output') that a search found; onPick({device, output} or null);
 * edit: {onDrop(id, row, mod), onPlace({row, mod})}, or null to look only; onPart(mod, row): a tap on the whole board on a small screen goes to that part.
 */
export default function CabinetFront({world, cabinet, mode, part = null, selected, hits = null, onPick, edit = null, onPart = null}) {
    const {t} = useTranslation(),
        svg = useRef(null),
        press = useRef(null),
        [drag, setDrag] = useState(null),
        size = drawingSize(cabinet, part ? {from: part.from, to: part.to, loose: part.from === 0} : {}),
        // (while editing everything stays in sight)
        lit = useMemo(() => hits || (selected && !edit ? relatedTo(world, selected.device, selected.output) : null), [world, selected, hits, !edit]),
        dimmed = (key) => !!lit && !lit.has(key),
        pointOf = (event) => {
            // (a drawing that is only moved and scaled)
            const {a = 1, d = 1, e = 0, f = 0} = svg.current?.getScreenCTM?.() || {}
            return {x: (event.clientX - e) / a, y: (event.clientY - f) / d}
        },
        pick = (device, output) => {
            const tapped = cabinet.devices.find((one) => one.id === device)
            if (onPart) return onPart(tapped?.mod ?? 0, tapped?.loose ? 'loose' : tapped?.row)
            onPick(selected?.device === device && (selected.output || null) === (output || null) ? null : {device, output: output || null})
        }
    const start = (event, device) => {
        if (!edit || onPart || event.button > 0) return
        const point = pointOf(event),
            // (a loose one is taken in its middle)
            grip = device.loose ? deviceWidth(device) / 2 : placeAt(cabinet, point).mod - device.mod
        press.current = {device, grip, x: event.clientX, y: event.clientY, moved: false}
        event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    const move = (event) => {
        const held = press.current
        if (!held || (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) < DRAG_FROM)) return
        held.moved = true
        const {row, mod} = placeAt(cabinet, pointOf(event)),
            wanted = Math.min(cabinet.rows - 1, Math.max(0, row))
        setDrag({device: held.device, row: wanted, mod: nearestPlace(cabinet, wanted, mod - held.grip, deviceWidth(held.device), new Set([held.device.id]))})
    }
    const stop = (drop) => () => {
        const held = press.current
        press.current = null
        if (held?.moved) {
            // the click that follows right away is the end of the drag; a later one is a click again
            const drawing = svg.current,
                swallow = (event) => event.stopPropagation()
            drawing?.addEventListener('click', swallow, {capture: true})
            setTimeout(() => (drawing?.removeEventListener('click', swallow, {capture: true}), setDrag(null)), 0)
            if (drop && drag && drag.mod !== null) edit.onDrop(held.device.id, drag.row, drag.mod)
        }
    }
    const events = (id, output) => {
        const device = cabinet.devices.find((one) => one.id === id),
            onClick = (event) => {
                event.stopPropagation()
                pick(id, output)
            }
        if (output) return {onClick, role: 'button', 'aria-label': [device.name, deviceView(world, cabinet, device).outputs.find((one) => one.id === output)?.code].filter(Boolean).join(' ')}
        const {row, place} = countedPlace(device)
        return {
            onClick,
            role: 'button',
            tabIndex: 0,
            'aria-label': [deviceView(world, cabinet, device).name || t('cabinets.kinds.' + device.kind), row && t('cabinets.at', {row, place})].filter(Boolean).join(', '),
            onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') return event.preventDefault(), pick(id)
                const step = {ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0]}[event.key]
                if (!edit || !step || device.loose) return
                event.preventDefault()
                // over what is beside it, to the first place where it fits
                const row = device.row + step[0],
                    width = deviceWidth(device)
                if (step[0]) return row >= 0 && row < cabinet.rows && edit.onDrop(id, row, device.mod)
                for (let mod = device.mod + step[1]; mod >= 0 && mod + width <= modulesOf(cabinet); mod += step[1])
                    if (nearestPlace(cabinet, row, mod, width, new Set([id])) === mod) return edit.onDrop(id, row, mod)
            },
            ...(edit && !onPart ? {onPointerDown: (event) => start(event, device), onPointerMove: move, onPointerUp: stop(true), onPointerCancel: stop(false), style: {cursor: 'grab'}} : {}),
        }
    }
    const onBackground = (event) => {
        const {row, mod, covered} = placeAt(cabinet, pointOf(event))
        if (onPart) return onPart(mod, Math.min(cabinet.rows - 1, Math.max(0, row)))
        // (on the plastic between two fields nothing can be put)
        if (edit && covered) return
        if (edit && row >= 0 && row < cabinet.rows && mod >= 0 && mod < modulesOf(cabinet)) return edit.onPlace({row, mod: Math.floor(mod)})
        onPick(null)
    }
    const from = part ? size.x : 0
    return (
        <svg
            ref={svg}
            id="cabinet-front"
            className={'cabinet-front' + (edit ? ' editing' : '') + (drag ? ' dragging' : '')}
            // the numbers of the rows stay beside every part
            viewBox={`${from} 0 ${size.width} ${size.height}`}
            role="group"
            aria-label={cabinet.name}
            onClick={onBackground}
        >
            <rect x={from} y="0" width={size.width} height={size.height} fill="#fbfcfd" />
            <CabinetDrawing world={world} cabinet={cabinet} mode={mode} selected={selected} dimmed={dimmed} events={events} edit={!!edit} loose={!part || part.from === 0} />
            {from > 0 &&
                Array.from({length: cabinet.rows}, (_, row) => (
                    <g key={row} pointerEvents="none">
                        <rect x={from} y={MARGIN.top + row * PITCH + ABOVE - 2} width={MARGIN.left - 2} height={DEVICE_HEIGHT + 4} fill={COVER} />
                        <circle cx={from + 10} cy={MARGIN.top + row * PITCH + ABOVE + DEVICE_HEIGHT / 2} r="7.5" fill="#1c2430" />
                        <text x={from + 10} y={MARGIN.top + row * PITCH + ABOVE + DEVICE_HEIGHT / 2 + 3.2} fontSize="9" fontWeight="700" textAnchor="middle" fill="#fff">
                            {row + 1}
                        </text>
                    </g>
                ))}
            {drag && drag.mod !== null && (
                <g pointerEvents="none">
                    <rect x={xOf(cabinet, drag.mod)} y={MARGIN.top + drag.row * PITCH + ABOVE} width={deviceWidth(drag.device) * MODULE} height={DEVICE_HEIGHT} rx="2" fill="#0a6cff" fillOpacity=".25" stroke="#0a6cff" strokeWidth="1.6" />
                    <g opacity=".85">
                        <DeviceDrawing world={world} cabinet={cabinet} device={drag.device} mode={mode} at={{x: xOf(cabinet, drag.mod), y: MARGIN.top + drag.row * PITCH + ABOVE, w: deviceWidth(drag.device) * MODULE}} />
                    </g>
                </g>
            )}
        </svg>
    )
}

/** Only the row of a device with that device lit, for a page about a circuit: which one in the board is it? */
export function CabinetStrip({world, place, onClick}) {
    const {t} = useTranslation(),
        {cabinet, device} = place,
        total = modulesOf(cabinet)
    if (device.loose) return null
    // at most sixteen modules around it: on a phone they are still readable
    const width = Math.min(total, 16),
        from = Math.min(total - width, Math.max(0, Math.round(device.mod + deviceWidth(device) / 2 - width / 2))),
        {row, place: number} = countedPlace(device)
    return (
        <svg
            className="cabinet-strip"
            viewBox={`${xOf(cabinet, from) - 2} ${MARGIN.top + device.row * PITCH + 3} ${xOf(cabinet, from + width, true) - xOf(cabinet, from) + 4} ${PITCH - 1}`}
            role={onClick ? 'button' : 'img'}
            tabIndex={onClick ? 0 : undefined}
            aria-label={cabinet.name + ', ' + t('cabinets.at', {row, place: number})}
            onClick={onClick}
            onKeyDown={onClick && ((event) => event.key === 'Enter' && onClick())}
        >
            <CabinetDrawing world={world} cabinet={cabinet} mode="kind" selected={{device: device.id, output: null}} dimmed={(key) => key !== device.id} rows={[device.row, device.row + 1]} loose={false} lines={false} />
        </svg>
    )
}
