// SPDX-License-Identifier: AGPL-3.0-only
// One device as a small diagram: at the top what feeds and switches it, and below it line by line what is behind it. For a relay module of Velbus that
// is a contact per output with the lamp, the socket or the contactor on it; for a breaker everything on its circuit.
import {t} from '../../i18n/translate.js'
import {countedPlace} from '../../model/cabinets.js'
import {branchesOf, CABINET_COLOURS, deviceView, elementName, pathTo} from '../../model/cabinetView.js'
import {typeOf} from '../../symbols/symbolLibrary.js'
import SymbolGraphic from '../../symbols/SymbolGraphic.jsx'
import {symbolScale, wrapped} from './CabinetDrawing.jsx'

const WIDTH = 380,
    TRUNK = 20,
    INK = '#1c2430',
    SOFT = '#5b6b80',
    LINE = {fill: 'none', stroke: INK, strokeWidth: 1.5, strokeLinecap: 'round'}

/** "rij 3, plaats 9", with the board in front of it when it is another one. */
export const placeName = (place, here) => {
    const {row, place: number} = countedPlace(place.device),
        where = row ? t('cabinets.at', {row, place: number}) : t('cabinets.loose')
    return place.cabinet.id === here?.id ? where : place.cabinet.name + ', ' + where
}

// how an output works, as it is drawn in a wiring diagram: a contact, a dimmer, up and down
const Contact = ({x, y, kind}) => {
    if (kind === 'dimmer')
        return (
            <g {...LINE}>
                <circle cx={x + 12} cy={y} r="7.5" fill="#fff" />
                <path d={`M${x} ${y}h4.5M${x + 19.5} ${y}h4.5M${x + 6.5} ${y + 5.5}l11-11`} />
            </g>
        )
    if (kind === 'blind')
        return (
            <g {...LINE}>
                <path d={`M${x} ${y}h4M${x + 20} ${y}h4M${x + 8} ${y - 1.5}v-6m-2.6 2.6 2.6-2.6 2.6 2.6M${x + 16} ${y + 1.5}v6m-2.6-2.6 2.6 2.6 2.6-2.6`} />
                <circle cx={x + 4.6} cy={y} r="1.3" fill={INK} />
                <circle cx={x + 19.4} cy={y} r="1.3" fill={INK} />
            </g>
        )
    if (kind === 'contact')
        return (
            <g {...LINE}>
                <path d={`M${x} ${y}h6l13-7M${x + 18} ${y}h6`} />
                <circle cx={x + 6} cy={y} r="1.4" fill={INK} />
                <circle cx={x + 18} cy={y} r="1.4" fill="#fff" />
            </g>
        )
    return <path d={`M${x} ${y}h24`} {...LINE} />
}
const contactOf = (view, branch) => {
    const type = view.device.type || '',
        control = branch.control
    if (control === 'rolluik' || /BLE|BL\b/.test(type)) return 'blind'
    if (control === 'dimmermodule' || control === 'dimmer' || /DMI|DC|LED/.test(type)) return 'dimmer'
    return view.outputs.length || control ? 'contact' : 'line'
}
const roomsOf = (branch) => [...new Set(branch.loads.map((load) => load.room).filter((room) => room && !branch.name.includes(room)))].join(', ')

/** Its lines and height: [{y, height, ...}] of the feeds and the branches. */
export const diagramOf = (world, view) => {
    // a breaker or a differential: the nearest thing in front of it that is in a board
    const before = view.outputs.length || view.drivers.length || !view.node ? null : pathTo(world, view.node.id).slice(0, -1).findLast((step) => step.place && step.place.device.id !== view.id),
        ofCircuits = view.circuits.filter((id) => id !== view.circuit?.id)
    const feeds = [
            ...(before && !ofCircuits.includes(before.id) ? [{key: before.id, symbol: before.type === 'diff' ? 'diff' : 'hoofdschakelaar', title: deviceView(world, before.place.cabinet, before.place.device).name || before.name, sub: [deviceView(world, before.place.cabinet, before.place.device).spec, placeName(before.place, view.cabinet)].filter(Boolean).join(' · '), target: before.place}] : []),
            ...ofCircuits.map((id) => ({key: id, symbol: 'kring', title: elementName(world, id) || t('cabinets.noName'), sub: [world.rowOf.get(id)?.curve + (world.rowOf.get(id)?.amp || ''), world.places.has(id) && placeName(world.places.get(id), view.cabinet)].filter(Boolean).join(' · '), target: world.places.get(id)})),
            ...view.drivers.map((driver) => ({key: driver.output.id, symbol: 'domotica', switched: true, title: t('cabinets.switchedBy', {name: [driver.device.name, driver.output.code].filter(Boolean).join(' ')}), sub: placeName(driver, view.cabinet) + (driver.output.unsure ? ' · ' + t('cabinets.unsure') : ''), target: driver})),
        ],
        branches = branchesOf(world, view)
    let y = 8
    const lines = feeds.map((feed) => ({...feed, y: (y += 34) - 34}))
    if (feeds.length) y += 4
    const start = y,
        rows = branches.map((branch) => {
            const title = wrapped(branch.name || (branch.free ? t('cabinets.outputFree') : t('cabinets.noName')), 34, 2),
                sub = [branch.spec, branch.loads?.some((load) => load.count > 1) && branch.loads.map((load) => load.count).reduce((sum, count) => sum + count, 0) + ' ×', roomsOf(branch), branch.via && t('cabinets.via', {device: t('cabinets.kinds.' + branch.via.device.kind).toLowerCase(), place: placeName(branch.via, view.cabinet)}), !branch.via && branch.place && branch.place.device.id !== view.id && placeName(branch.place, view.cabinet), branch.unsure && t('cabinets.unsure'), branch.gone && t('cabinets.gone')].filter(Boolean).join(' · '),
                subs = wrapped(sub, 46, 2),
                height = Math.max(34, 14 + title.length * 13 + subs.length * 11)
            y += height
            return {...branch, y: y - height, height, title, subs}
        })
    return {feeds: lines, branches: rows, start, height: y + 6}
}

/** `onPick({device, output})`: a click on something that is in a board. `plain`: without clicks, for paper. */
export default function DeviceDiagram({world, view, selected = null, onPick, x = 0, y = 0}) {
    const {feeds, branches, start, height} = diagramOf(world, view),
        middle = (branch) => branch.y + branch.height / 2,
        last = branches.at(-1),
        pick = (target) => (onPick && target ? {role: 'button', tabIndex: 0, className: 'cab-link', onClick: () => onPick(target), onKeyDown: (event) => event.key === 'Enter' && onPick(target)} : {}),
        placed = (place) => place && {device: place.device.id, output: place.output?.id}
    return (
        <g transform={`translate(${x} ${y})`} fontFamily="Arimo, Helvetica, Arial, sans-serif" data-height={height}>
            {feeds.map((feed) => (
                <g key={feed.key} {...pick(placed(feed.target))}>
                    <rect x="6" y={feed.y} width={WIDTH - 12} height="29" rx="5" fill="#f1f4f8" />
                    <SymbolGraphic shapes={typeOf(world.project, feed.symbol).shapes || []} x={TRUNK + 2} y={feed.y + 14.5} size={19} stroke={feed.switched ? CABINET_COLOURS.control : INK} strokeWidth={1.7} />
                    <text x="42" y={feed.y + 12.5} fontSize="11.5" fontWeight="700" fill={INK}>
                        {wrapped(feed.title, 48, 1)[0]}
                    </text>
                    <text x="42" y={feed.y + 24} fontSize="9.5" fill={SOFT}>
                        {feed.sub}
                    </text>
                </g>
            ))}
            {branches.map((branch) => (
                <rect key={branch.id} x="6" y={branch.y + 1} width={WIDTH - 12} height={branch.height - 2} rx="5" fill={selected?.output && branch.target?.output === selected.output && branch.target.device === selected.device ? '#e0ebff' : '#fff'} />
            ))}
            {last && <path d={`M${TRUNK} ${feeds.length ? start - 9 : start}V${middle(last)}`} {...LINE} />}
            {branches.map((branch) => {
                const at = middle(branch),
                    colour = CABINET_COLOURS[branch.colour] || INK,
                    kind = contactOf(view, branch),
                    code = branch.code || '',
                    // the letter of the output stands on the line; without one the symbol comes nearer
                    left = code ? TRUNK + 8 + Math.max(16, code.length * 6.6 + 8) : TRUNK + 8,
                    contact = branch.free ? null : kind,
                    symbolAt = 118,
                    target = branch.target && (branch.via ? {device: branch.via.device.id} : branch.target)
                return (
                    <g key={branch.id} data-branch={branch.id} {...pick(target)}>
                        <rect x="6" y={branch.y + 1} width={WIDTH - 12} height={branch.height - 2} rx="5" fill="transparent" />
                        <path d={`M${TRUNK} ${at}H${contact ? left + 2 : left + 14}`} {...LINE} />
                        {code && (
                            <>
                                <rect x={TRUNK + 8} y={at - 8} width={left - TRUNK - 8} height="16" rx="4" fill={branch.free ? '#a3acb8' : colour} />
                                <text x={(TRUNK + 8 + left) / 2} y={at + 4} fontSize="11" fontWeight="700" textAnchor="middle" fill="#fff">
                                    {code}
                                </text>
                            </>
                        )}
                        {contact && <Contact x={left + 2} y={at} kind={contact} />}
                        {!branch.free && <path d={`M${left + 26} ${at}H${symbolAt - 12}`} {...LINE} />}
                        {branch.via && (
                            <g {...LINE}>
                                <rect x={symbolAt - 28} y={at - 6} width="12" height="12" fill="#fff" />
                                <path d={`M${symbolAt - 28} ${at + 6}l12-12`} />
                            </g>
                        )}
                        {!branch.free && <SymbolGraphic shapes={typeOf(world.project, branch.symbol || 'vrij').shapes || []} x={symbolAt} y={at} size={25 * symbolScale(branch.symbol)} stroke={colour} strokeWidth={1.7 / symbolScale(branch.symbol)} />}
                        <text x="138" y={at - ((branch.title.length - 1) * 13 + branch.subs.length * 11) / 2 + 4} fontSize="11.5" fontWeight="700" fill={branch.free ? '#8a929c' : INK}>
                            {branch.title.map((line, index) => (
                                <tspan key={index} x="138" dy={index ? 13 : 0}>
                                    {line}
                                </tspan>
                            ))}
                            {branch.subs.map((line, index) => (
                                <tspan key={'sub' + index} x="138" dy={index ? 11 : 12} fontSize="9.5" fontWeight="400" fill={SOFT}>
                                    {line}
                                </tspan>
                            ))}
                        </text>
                    </g>
                )
            })}
        </g>
    )
}
/** The diagram of a device as a picture of its own. */
export function DeviceDiagramPicture({world, cabinet, device, ...props}) {
    const view = deviceView(world, cabinet, device),
        {height} = diagramOf(world, view)
    return (
        <svg className="cab-diagram" viewBox={`0 0 ${WIDTH} ${height}`} role={props.onPick ? 'group' : 'img'} aria-label={view.name || t('cabinets.kinds.' + view.kind)}>
            <DeviceDiagram world={world} view={view} {...props} />
        </svg>
    )
}
export const DIAGRAM_WIDTH = WIDTH
