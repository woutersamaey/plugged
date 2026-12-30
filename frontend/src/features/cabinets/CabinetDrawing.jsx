// SPDX-License-Identifier: AGPL-3.0-only
// The front of a distribution board as a drawing: its rows of DIN rail with every device on its place, in the colour of what it is for, and on a module
// what each of its outputs switches. Only shapes: the page Kasten (CabinetFront), the printed sheet and the picture for an assistant all use it.
import {t} from '../../i18n/translate.js'
import {coverBetween, devicesOf, deviceWidth, fieldsOf, gapsOf, modulesOf} from '../../model/cabinets.js'
import {CABINET_COLOURS, colourIn, deviceView, groupSpans, STATUS_COLOURS} from '../../model/cabinetView.js'
import {typeOf} from '../../symbols/symbolLibrary.js'
import SymbolGraphic from '../../symbols/SymbolGraphic.jsx'

/** The measures of the drawing: a module (17.5 mm in the board) is 20 units wide. */
export const MODULE = 20,
    DEVICE_HEIGHT = 82,
    ABOVE = 17,
    PITCH = DEVICE_HEIGHT + ABOVE + 9,
    MARGIN = {left: 22, right: 9, top: 6, bottom: 8}
const STRIP = 11,
    LOOSE_GAP = 6
const SELECTED = '#0a6cff',
    INK = '#1c2430'

/**
 * Where module `mod` begins on the drawing: after the plastic between the fields in front of it. `end`: where what stops at `mod` ends, so before the
 * plastic that comes there.
 */
export const xOf = (cabinet, mod, end = false) =>
    MARGIN.left + (mod + fieldsOf(cabinet).filter(({from}) => from > 0 && (from < mod || (from === mod && !end))).length * coverBetween(cabinet)) * MODULE

/** The size of the drawing of a board, or of a part of it: modules from..to and rows. Loose devices come on a line of their own under the rows. */
export const drawingSize = (cabinet, {from = 0, to = modulesOf(cabinet), rows = [0, cabinet.rows], loose = true} = {}) => {
    const hasLoose = loose && cabinet.devices.some((device) => device.loose)
    return {
        x: xOf(cabinet, from) - MARGIN.left,
        y: rows[0] * PITCH,
        width: MARGIN.left + xOf(cabinet, to, true) - xOf(cabinet, from) + MARGIN.right,
        height: MARGIN.top + (rows[1] - rows[0]) * PITCH + MARGIN.bottom + (hasLoose ? PITCH + 6 : 0),
    }
}
const rowTop = (row) => MARGIN.top + row * PITCH + ABOVE
/** Where a device is on the drawing: {x, y, w}. The loose ones stand beside each other under the last row. */
export const deviceBox = (cabinet, device) => {
    const w = deviceWidth(device) * MODULE
    if (!device.loose) return {x: xOf(cabinet, device.mod), y: rowTop(device.row), w: xOf(cabinet, device.mod + deviceWidth(device), true) - xOf(cabinet, device.mod)}
    const before = cabinet.devices.filter((other) => other.loose)
    let x = MARGIN.left
    for (const other of before) {
        if (other.id === device.id) break
        x += deviceWidth(other) * MODULE + LOOSE_GAP
    }
    return {x, y: rowTop(cabinet.rows) + 6, w}
}
/** The row and module under a point of the drawing; `covered`: there is the plastic between two fields, `mod` is then the edge of the nearest one. */
export const placeAt = (cabinet, point) => {
    const row = Math.floor((point.y - MARGIN.top) / PITCH),
        fields = fieldsOf(cabinet),
        at = fields.findLast(({from}) => point.x >= xOf(cabinet, from)) || fields[0],
        mod = at.from + (point.x - xOf(cabinet, at.from)) / MODULE,
        covered = mod > at.to && at !== fields.at(-1)
    return covered ? {row, mod: mod - at.to < coverBetween(cabinet) / 2 ? at.to - 0.01 : at.to, covered} : {row, mod, covered}
}

/** A colour mixed with white: `share` of the colour itself. */
const tint = (colour, share) => {
    const parts = [1, 3, 5].map((start) => parseInt(colour.slice(start, start + 2), 16))
    return '#' + parts.map((part) => Math.round(255 - (255 - part) * share).toString(16).padStart(2, '0')).join('')
}

/** A text in lines of at most `width` characters, at most `most` lines; what does not fit ends in an ellipsis. */
export const wrapped = (text, width, most) => {
    const lines = []
    String(text || '')
        .split(/\s+/)
        .filter(Boolean)
        .forEach((word) => {
            const last = lines.at(-1)
            if (last !== undefined && last.length + 1 + word.length <= width) lines[lines.length - 1] = last + ' ' + word
            else for (let rest = word; rest; ) {
                // a word that is longer than a line goes on, on the next one
                const cut = rest.length <= width ? rest.length : width - 1
                lines.push(rest.slice(0, cut) + (cut < rest.length ? '-' : ''))
                rest = rest.slice(cut)
            }
        })
    if (lines.length <= most) return lines
    return [...lines.slice(0, most - 1), lines[most - 1].slice(0, Math.max(1, width - 1)).replace(/-$/, '') + '…']
}
const AVERAGE = 0.54 // the width of a letter, as a share of its size
const fitting = (width, font) => Math.max(3, Math.floor(width / (font * AVERAGE) + 0.01))
/** The size at which a text fits on one line of `width`: at most `most`, at least `least`. */
const sizeFor = (text, width, most, least, average = AVERAGE) => Math.max(least, Math.min(most, width / Math.max(1, String(text).length * average)))
const longestWord = (text) => String(text).split(/\s+/).reduce((longest, word) => (word.length > longest.length ? word : longest), '')
// a lamp or a shutter fills only a small part of its symbol
const SMALL_SYMBOLS = {lichtpunt: 1.6, spot: 1.7, led: 1.7, tl: 1.3, noodlicht: 1.3, rolluik: 1.35, trafo: 1.35}
export const symbolScale = (type) => SMALL_SYMBOLS[type] || 1

/** The name of something in a box: upright when the box is narrow, as on the labels in a real board. */
const Label = ({text, x, y, w, h, colour = INK, font = 6.3}) => {
    if (!text) return null
    if (w >= 30) {
        // a little smaller when that keeps its longest word whole; a word that is too long for that is broken off at the usual size
        const whole = sizeFor(longestWord(text), w - 3, font, 0),
            size = whole < 4.5 ? font : whole,
            step = size * 1.13,
            lines = wrapped(text, fitting(w - 3, size), Math.max(1, Math.floor(h / step)))
        // (a text per line: that is how the PDF puts each of them in the middle)
        return lines.map((line, index) => (
            <text key={index} x={x + w / 2} y={y + (h - lines.length * step) / 2 + size * 0.88 + index * step} fontSize={size} fontWeight="700" textAnchor="middle" fill={colour}>
                {line}
            </text>
        ))
    }
    const size = Math.min(w < 14 ? 5 : 5.9, font),
        step = size * 1.08,
        lines = wrapped(text, fitting(h - 2, size), Math.max(1, Math.floor((w - 1) / step))),
        first = x + w / 2 - ((lines.length - 1) * step) / 2 + size * 0.34
    return lines.map((line, index) => (
        <text key={index} x={first + index * step} y={y + h - 1.5} fontSize={size} fontWeight="700" fill={colour} transform={`rotate(-90 ${first + index * step} ${y + h - 1.5})`}>
            {line}
        </text>
    ))
}
const Sign = ({project, type, x, y, size, colour}) => (type ? <SymbolGraphic shapes={typeOf(project, type).shapes || []} x={x} y={y} size={size * symbolScale(type)} stroke={colour} strokeWidth={1.8 / symbolScale(type)} /> : null)

/** The small round marks in the corner of a device: a question mark for what is not certain, a tick or an open circle for its test. */
const Mark = ({x, y, kind}) => {
    if (kind === 'unsure')
        return (
            <g>
                <circle cx={x} cy={y} r="3.7" fill="#b45309" />
                <text x={x} y={y + 2} fontSize="5.6" fontWeight="700" textAnchor="middle" fill="#fff">
                    ?
                </text>
            </g>
        )
    const colour = STATUS_COLOURS[kind]
    return (
        <g>
            <circle cx={x} cy={y} r="2.7" fill={kind === 'tested' ? colour : '#fff'} stroke={colour} strokeWidth="1" />
            {kind === 'tested' && <path d={`M${x - 1.3} ${y}l1 1.1 1.7-2.1`} fill="none" stroke="#fff" strokeWidth=".8" />}
        </g>
    )
}

/** One output on the front of a module: its letter, what kind of thing it switches and its name. */
const OutputCell = ({world, view, output, mode, x, y, w, h, dim, selected, props}) => {
    const colour = colourIn(world, view, mode, output),
        size = Math.min(14, w - 2)
    return (
        <g {...props} className="cab-output" data-output={output.id} opacity={dim ? 0.25 : 1}>
            <rect x={x} y={y} width={w} height={h} fill={output.free ? '#fff' : tint(colour, 0.13)} stroke={tint(colour, 0.45)} strokeWidth=".5" />
            <text x={x + w / 2} y={y + 8} fontSize={output.code.length > 3 ? 5.6 : 7} fontWeight="700" textAnchor="middle" fill={output.free ? '#8a929c' : colour}>
                {output.code}
            </text>
            {!output.free && <Sign project={world.project} type={output.symbol} x={x + w / 2} y={y + 17.5} size={size} colour={colour} />}
            <Label text={output.free ? '' : output.name + (output.unsure && !output.name.includes('?') ? ' ?' : '')} x={x} y={y + 26} w={w} h={h - 27} />
            {selected && <rect x={x + 0.6} y={y + 0.6} width={w - 1.2} height={h - 1.2} fill="none" stroke={SELECTED} strokeWidth="1.8" />}
        </g>
    )
}

/** A device on its place. `dimmed(key)`: is it out of focus (a device, or 'device:output')? `events(device, output)`: what makes it answer to a click. */
export function DeviceDrawing({world, cabinet, device, mode = 'kind', selected = null, dimmed = () => false, events = () => ({}), at = null}) {
    const view = deviceView(world, cabinet, device),
        {x, y, w} = at || deviceBox(cabinet, device),
        colour = colourIn(world, view, mode),
        h = DEVICE_HEIGHT,
        wide = w >= 30,
        dim = dimmed(device.id),
        chosen = selected?.device === device.id,
        cells = view.outputs.length,
        driver = view.drivers[0],
        // (a long name does not fit under a narrow device: then only the output)
        driverFull = driver && [String(driver.device.name || '').trim(), driver.output.code].filter(Boolean).join(' '),
        driverName = driverFull && driverFull.length > w / 2.6 ? '\u2191 ' + driver.output.code : driverFull,
        spec = view.spec || (cells ? '' : wide ? device.type || '' : ''),
        strip = device.off ? t('cabinets.offShort') : device.unsure && !wide ? '' : spec,
        name = view.name || (view.gone ? t('cabinets.gone') : '') || device.type || t('cabinets.kinds.' + device.kind),
        foot = driverName ? 9 : 0
    return (
        <g {...events(device.id)} className="cab-device" data-device={device.id} opacity={dim ? 0.25 : device.off ? 0.6 : 1}>
            <rect x={x + 0.4} y={y} width={w - 0.8} height={h} rx="1.8" fill="#fff" stroke={tint(colour, 0.7)} strokeWidth=".8" />
            <path d={`M${x + 0.4} ${y + STRIP}V${y + 1.8}q0-1.8 1.8-1.8H${x + w - 2.2}q1.8 0 1.8 1.8V${y + STRIP}z`} fill={colour} />
            {cells > 0 ? (
                <>
                    <text x={x + 3} y={y + 8} fontSize="7" fontWeight="700" fill="#fff">
                        {wrapped(name, fitting(w >= 60 ? w * 0.52 : w - 12, 7), 1)[0]}
                    </text>
                    {w >= 60 && (
                        <text x={x + w - (device.unsure ? 11 : 3)} y={y + 7.7} fontSize="5" textAnchor="end" fill="#fff" fillOpacity=".85">
                            {device.type}
                        </text>
                    )}
                    {view.outputs.map((output, index) => (
                        <OutputCell
                            key={output.id}
                            world={world}
                            view={view}
                            output={output}
                            mode={mode}
                            x={x + 0.8 + (index * (w - 1.6)) / cells}
                            y={y + STRIP}
                            w={(w - 1.6) / cells}
                            h={h - STRIP - 0.6}
                            dim={!dim && dimmed(device.id + ':' + output.id)}
                            selected={chosen && selected.output === output.id}
                            props={events(device.id, output.id)}
                        />
                    ))}
                </>
            ) : (
                <>
                    <text x={x + (w - (device.unsure && wide ? 9 : 0)) / 2} y={y + 8.1} fontSize={sizeFor(strip, w - (device.unsure ? 18 : 3), wide ? 7 : 6.4, 4.2, 0.64)} fontWeight="700" textAnchor="middle" fill="#fff">
                        {wrapped(strip, fitting(w - (device.unsure ? 14 : 1), 4.2), 1)[0]}
                    </text>
                    <rect x={x + 0.9} y={y + 32} width={w - 1.8} height={h - 32.9} fill={tint(colour, 0.12)} />
                    <Sign project={world.project} type={view.symbol} x={x + w / 2} y={y + (wide ? 21.5 : 23)} size={wide ? 18 : 13} colour={colour} />
                    <Label text={name} x={x + 1} y={y + 33} w={w - 2} h={h - 35 - foot} />
                    {driverName && (
                        <>
                            <rect x={x + 0.9} y={y + h - foot} width={w - 1.8} height={foot - 0.9} fill={tint(CABINET_COLOURS.control, 0.9)} />
                            <text x={x + w / 2} y={y + h - 3} fontSize={driverName.length > 6 ? 4.4 : 5.4} fontWeight="700" textAnchor="middle" fill="#fff">
                                {driverName}
                            </text>
                        </>
                    )}
                    {view.status && <Mark x={x + (wide ? 5.5 : w - 4.2)} y={y + (wide ? 16.5 : 15)} kind={view.status} />}
                    {wide && view.phase && (
                        <text x={x + w - 3} y={y + 18.5} fontSize="5.4" fontWeight="700" textAnchor="end" fill="#6b7480">
                            {view.phase}
                        </text>
                    )}
                </>
            )}
            {device.unsure && <Mark x={x + w - (wide || cells ? 5 : w / 2)} y={y + 5.4} kind="unsure" />}
            {view.gone && !device.unsure && <Mark x={x + w - 5} y={y + 5.4} kind="unsure" />}
            {chosen && !selected.output && <rect x={x - 0.6} y={y - 1} width={w + 1.2} height={h + 2} rx="2.5" fill="none" stroke={SELECTED} strokeWidth="2.4" />}
        </g>
    )
}

/** Where the lines to and from what is selected run: [{x1, y1, x2, y2}], between devices of this board. */
export const connectionsOf = (world, cabinet, selected) => {
    const found = selected && world.devices.get(selected.device)
    if (!found || found.cabinet.id !== cabinet.id) return []
    const here = (place) => place?.cabinet.id === cabinet.id,
        ends = (device, output) => {
            const {x, y, w} = deviceBox(cabinet, device),
                index = (device.outputs || []).findIndex((one) => one.id === output),
                count = device.outputs?.length || 1
            return {x: index < 0 ? x + w / 2 : x + ((index + 0.5) * w) / count, y}
        },
        view = deviceView(world, cabinet, found.device),
        lines = [],
        add = (from, fromOutput, to, toOutput) => from.id !== to.id && lines.push({from: ends(from, fromOutput), to: ends(to, toOutput), key: [from.id, fromOutput, to.id, toOutput].join()}),
        outputs = view.outputs.filter((output) => !selected.output || output.id === selected.output)
    // what feeds it, what switches it, what it switches
    ;(selected.output ? outputs.map((output) => output.circuit).filter(Boolean) : view.circuits).forEach((circuit) => {
        const place = world.places.get(circuit)
        if (here(place)) add(place.device, null, found.device, selected.output || null)
    })
    view.drivers.forEach((driver) => here(driver) && add(driver.device, driver.output.id, found.device, null))
    outputs.forEach((output) => here(output.via) && add(found.device, output.id, output.via.device, null))
    const node = found.device.node
    if (node && !view.outputs.length)
        cabinet.devices.forEach((other) => {
            if (other.id === found.device.id) return
            const own = world.nodes.get(other.node)
            if (own?.circuit?.id === node || (other.kind !== 'rcd' && own?.node.type === 'kring' && own.group?.id === node)) add(found.device, null, other, null)
            ;(other.outputs || []).forEach((output) => world.nodes.get(output.node)?.circuit?.id === node && add(found.device, null, other, output.id))
        })
    return [...new Map(lines.map((line) => [line.key, line])).values()].map(({from, to}) => {
        // from the bottom of the upper one to the top of the lower one; on the same row an arc over them
        const [a, b] = from.y <= to.y ? [from, to] : [to, from]
        return Math.abs(a.y - b.y) < 1 ? {x1: a.x, y1: a.y, x2: b.x, y2: b.y, level: true} : {x1: a.x, y1: a.y + DEVICE_HEIGHT, x2: b.x, y2: b.y, level: false}
    })
}
const Connections = ({lines}) =>
    lines.map(({x1, y1, x2, y2, level}, index) => {
        const middle = level ? y1 - 11 : (y1 + y2) / 2
        return (
            <g key={index} pointerEvents="none">
                <path d={`M${x1} ${y1}C${x1} ${middle} ${x2} ${middle} ${x2} ${y2}`} fill="none" stroke="#fff" strokeWidth="3" strokeOpacity=".8" />
                <path d={`M${x1} ${y1}C${x1} ${middle} ${x2} ${middle} ${x2} ${y2}`} fill="none" stroke={SELECTED} strokeWidth="1.3" />
                <circle cx={x1} cy={y1} r="1.9" fill={SELECTED} />
                <circle cx={x2} cy={y2} r="1.9" fill={SELECTED} />
            </g>
        )
    })

/** The colour of the cover plates, and the lines on the piece between two fields: nothing can be put there. */
export const COVER = '#c9cfd7'
export const Hatch = ({x, y, w, h}) => {
    const step = 7,
        lines = []
    for (let at = step; at < w + h; at += step) lines.push(`M${x + Math.min(at, w)} ${y + Math.max(0, at - w)}L${x + Math.max(0, at - h)} ${y + Math.min(at, h)}`)
    return (
        <g className="cab-covered">
            <title>{t('cabinets.covered')}</title>
            <rect x={x} y={y} width={w} height={h} rx="1.5" fill="#b4bcc7" />
            <path d={lines.join('')} fill="none" stroke="#9aa4b1" strokeWidth="1.1" />
        </g>
    )
}

/**
 * The front of a board. mode: how it is coloured (COLOUR_MODES); selected: {device, output}; dimmed, events: see DeviceDrawing; rows: [first, last + 1];
 * edit: also the free places as they can be clicked; only for a drawing that is worked on. lines: what is selected is joined to what belongs to it.
 */
export default function CabinetDrawing({world, cabinet, mode, selected, dimmed, events, rows = [0, cabinet.rows], edit = false, loose = true, lines = true}) {
    const modules = modulesOf(cabinet),
        fields = fieldsOf(cabinet),
        whole = xOf(cabinet, modules, true) - MARGIN.left,
        list = Array.from({length: rows[1] - rows[0]}, (_, index) => rows[0] + index),
        apart = cabinet.devices.filter((device) => device.loose)
    return (
        <g fontFamily="Arimo, Helvetica, Arial, sans-serif">
            {list.map((row) => {
                const top = rowTop(row),
                    middle = top + DEVICE_HEIGHT / 2
                return (
                    <g key={row} data-row={row}>
                        {/* the cover plates, with an opening per field: only there is a rail, and room for a device */}
                        <rect className="cab-cover" x="1" y={top - ABOVE + 3} width={MARGIN.left + whole + MARGIN.right - 2} height={PITCH - 3} rx="2" fill={COVER} />
                        {fields.map(({from, to}) => {
                            const x = xOf(cabinet, from),
                                width = xOf(cabinet, to, true) - x
                            return (
                                <g key={from}>
                                    {from > 0 && <Hatch x={x - coverBetween(cabinet) * MODULE + 2} y={top - 1} w={coverBetween(cabinet) * MODULE - 4} h={DEVICE_HEIGHT + 2} />}
                                    <rect x={x - 1.4} y={top - 1.4} width={width + 2.8} height={DEVICE_HEIGHT + 2.8} rx="1.5" fill="#f7f9fb" stroke="#8a95a3" strokeWidth=".7" />
                                    <rect x={x - 1} y={middle - 9} width={width + 2} height="18" fill="#cdd5de" />
                                    <rect x={x - 1} y={middle - 6} width={width + 2} height="12" fill="#e3e8ee" />
                                </g>
                            )
                        })}
                        <circle cx="10" cy={middle} r="7.5" fill={INK} />
                        <text x="10" y={middle + 3.2} fontSize="9" fontWeight="700" textAnchor="middle" fill="#fff">
                            {row + 1}
                        </text>
                        {Array.from({length: modules}, (_, index) => (
                            <text key={index} x={xOf(cabinet, index) + 0.5 * MODULE} y={top + DEVICE_HEIGHT + 6.8} fontSize="4.6" textAnchor="middle" fill="#4b5563">
                                {index + 1}
                            </text>
                        ))}
                        {gapsOf(cabinet, row).map((gap) => {
                            const x = xOf(cabinet, gap.mod)
                            return (
                                <g key={gap.mod}>
                                    {edit && Array.from({length: Math.ceil(gap.w)}, (_, index) => <rect key={index} x={x + index * MODULE + 1} y={top + 1} width={Math.min(1, gap.w - index) * MODULE - 2} height={DEVICE_HEIGHT - 2} rx="1.5" fill="#fff" fillOpacity=".55" stroke="#8ea0b5" strokeWidth=".6" strokeDasharray="2 2" />)}
                                    {gap.w >= 2 && (
                                        <text x={x + (gap.w * MODULE) / 2} y={middle + 2.4} fontSize="6.6" textAnchor="middle" fill="#5b6b80">
                                            {t('cabinets.free', {count: gap.w})}
                                        </text>
                                    )}
                                </g>
                            )
                        })}
                        {groupSpans(world, cabinet, row).map((span) => (
                            <g key={span.group + span.from}>
                                <path d={`M${xOf(cabinet, span.from) + 1} ${top - 0.6}V${top - 9.5}H${xOf(cabinet, span.to, true) - 1}V${top - 0.6}`} fill="none" stroke={span.colour} strokeWidth="1.1" />
                                <rect x={xOf(cabinet, span.from) + 5} y={top - 14} width={Math.min((span.to - span.from) * MODULE - 10, span.label.length * 3.6 + 6)} height="8.4" rx="1.5" fill="#fff" />
                                <text x={xOf(cabinet, span.from) + 8} y={top - 7.6} fontSize="6.2" fontWeight="700" fill={span.colour}>
                                    {wrapped(span.label, fitting((span.to - span.from) * MODULE - 14, 6.2), 1)[0]}
                                </text>
                            </g>
                        ))}
                        {devicesOf(cabinet, row).map((device) => (
                            <DeviceDrawing key={device.id} world={world} cabinet={cabinet} device={device} mode={mode} selected={selected} dimmed={dimmed} events={events} />
                        ))}
                    </g>
                )
            })}
            {loose && apart.length > 0 && (
                <g data-row="loose">
                    <text x={MARGIN.left} y={rowTop(cabinet.rows) + 1} fontSize="7" fontWeight="700" fill="#5b6b80">
                        {t('cabinets.looseTitle')}
                    </text>
                    {apart.map((device) => (
                        <DeviceDrawing key={device.id} world={world} cabinet={cabinet} device={device} mode={mode} selected={selected} dimmed={dimmed} events={events} />
                    ))}
                </g>
            )}
            {lines && <Connections lines={connectionsOf(world, cabinet, selected)} />}
        </g>
    )
}
