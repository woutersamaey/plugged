// SPDX-License-Identifier: AGPL-3.0-only
// Kasten: the distribution boards as they hang on the wall. Look something up (which breaker is the dining table on, and where is it?), see what hangs on
// every output of a relay module, and put the devices where they are.
import {useEffect, useMemo, useRef, useState} from 'react'
import Icon from '../../components/Icon.jsx'
import Overlay from '../../components/Overlay.jsx'
import ZoomControls from '../../components/ZoomControls.jsx'
import ZoomPane from '../../components/ZoomPane.jsx'
import {useTranslation} from '../../i18n/I18nProvider.jsx'
import {readSetting, writeSetting} from '../../hooks/settings.js'
import {useHistoryPart} from '../../hooks/useBackButton.js'
import {useWindowWidth} from '../../hooks/useFillHeight.js'
import {cabinetsOf, deviceFor, devicesOf, droppedDevice, freeModules, modelOf, partsOf, placedDevice, withCabinet} from '../../model/cabinets.js'
import {cabinetWorld, COLOUR_MODES, deviceView, findInCabinets, legendOf} from '../../model/cabinetView.js'
import {counted} from '../../model/workText.js'
import {AddDevice, CabinetSetup, UnplacedList} from './CabinetDialogs.jsx'
import CabinetFront from './CabinetFront.jsx'
import {legendText} from './CabinetSheet.jsx'
import {DeviceDiagramPicture, placeName} from './DeviceDiagram.jsx'
import DevicePanel from './DevicePanel.jsx'

const COLOUR_KEY = 'plugged.cabinets.colours',
    CABINET_KEY = 'plugged.cabinets.board',
    MOST_HITS = 12,
    // narrower than this (px) a device on the whole board is too small for a finger: first the part of the board, then the device
    WHOLE_WIDTH = 640

/** What the colours mean, and the little circles of the circuits. */
function Legend({world, cabinet, mode}) {
    const {t} = useTranslation()
    return (
        <ul className="cabinet-legend" id="cabinet-legend">
            {legendOf(world, cabinet, mode).map((entry) => (
                <li key={entry.key}>
                    <i style={{background: entry.colour}} />
                    {legendText(entry, mode)}
                </li>
            ))}
            {mode !== 'status' && (
                <>
                    {cabinet.fields.length > 1 && (
                        <li>
                            <i className="covered" />
                            {t('cabinets.covered')}
                        </li>
                    )}
                    <li>
                        <i className="round tested" />
                        {t('cabinets.legend.status.tested')}
                    </li>
                    <li>
                        <i className="round" />
                        {t('cabinets.legend.status.assumed')}
                    </li>
                </>
            )}
        </ul>
    )
}

/** Every module with outputs as a card with its diagram. */
function Modules({world, cabinets, selected, onPick, onShow}) {
    const {t} = useTranslation(),
        list = cabinets.flatMap((cabinet) => devicesOf(cabinet).filter((device) => device.outputs?.length).map((device) => ({cabinet, device})))
    if (!list.length) return <p className="card soft">{t('cabinets.noModules')}</p>
    return (
        <div className="modulecards" id="cabinet-modules">
            {list.map((place) => {
                const view = deviceView(world, place.cabinet, place.device)
                return (
                    <section key={place.device.id} className="card modulecard" data-module={place.device.id}>
                        <header className="spread">
                            <button type="button" className="linklike" onClick={() => onShow(place)}>
                                <b>{view.name || place.device.type}</b>
                                <small className="soft">{[place.device.type, placeName(place, cabinets.length === 1 ? place.cabinet : null)].filter(Boolean).join(' · ')}</small>
                            </button>
                            {place.device.unsure && <Icon name="question" size={18} label={t('cabinets.unsure')} />}
                        </header>
                        <DeviceDiagramPicture world={world} cabinet={place.cabinet} device={place.device} selected={selected} onPick={onPick} />
                    </section>
                )
            })}
        </div>
    )
}

export default function CabinetsPage({project, setProject, narrow, restricted, target, onNavigate, onStatus, onPrint}) {
    const {t} = useTranslation(),
        world = useMemo(() => cabinetWorld(project), [project]),
        small = useWindowWidth() < WHOLE_WIDTH,
        cabinets = cabinetsOf(project),
        [cabinetId, setCabinetId] = useState(() => readSetting(CABINET_KEY, '')),
        [view, setView] = useState('front'),
        [mode, setMode] = useState(() => (COLOUR_MODES.includes(readSetting(COLOUR_KEY, 'kind')) ? readSetting(COLOUR_KEY, 'kind') : 'kind')),
        [selected, setSelected] = useState(null),
        [part, setPart] = useState(null),
        [zoom, setZoom] = useState(1),
        [search, setSearch] = useState(''),
        [editing, setEditing] = useState(false),
        [adding, setAdding] = useState(null),
        [setup, setSetup] = useState(null),
        [everywhere, setEverywhere] = useState(false),
        // the row to bring into sight once the board is shown (a number, or 'loose')
        rowToShow = useRef(null),
        cabinet = cabinets.find((one) => one.id === cabinetId) || cabinets[0] || null,
        parts = cabinet ? partsOf(cabinet) : [],
        shownPart = part !== null && parts.length > 1 ? parts[part] || null : null,
        chosen = selected && world.devices.get(selected.device),
        hits = useMemo(() => (search.trim() ? findInCabinets(world, search) : []), [world, search]),
        lit = useMemo(() => (search.trim() ? new Set(hits.flatMap((hit) => [hit.device.id, ...(hit.output ? [hit.device.id + ':' + hit.output] : (hit.device.outputs || []).map((output) => hit.device.id + ':' + output.id))])) : null), [hits, search])
    const open = (id) => {
        setCabinetId(id)
        writeSetting(CABINET_KEY, id || '')
        setPart(null)
        setZoom(1)
    }
    useEffect(() => {
        const row = rowToShow.current === null ? null : document.querySelector(`#cabinet-front [data-row="${rowToShow.current}"]`)
        if (!row) return
        rowToShow.current = null
        const {top, bottom} = row.getBoundingClientRect()
        if (top < 60 || bottom > innerHeight - 60) row.scrollIntoView?.({block: 'center'})
    })
    // a device, in whichever board it is; on a small screen the part of the board it is in. `show`: also its row, when it was not clicked in the board
    const select = (next, holder = null, show = false) => {
        setSelected(next)
        const id = holder || (next && world.devices.get(next.device)?.cabinet.id)
        if (!next || !id) return
        const home = cabinets.find((one) => one.id === id)
        if (id !== cabinet?.id) open(id)
        const device = home?.devices.find((one) => one.id === next.device),
            pieces = home ? partsOf(home) : []
        if (show && device) rowToShow.current = device.loose ? 'loose' : device.row
        if (small && pieces.length > 1) setPart(device && !device.loose ? Math.max(0, pieces.findIndex((piece) => device.mod < piece.to)) : 0)
    }
    // from a circuit or the test round (App.jsx, navigate): {to: 'cabinets', device, output} shows a device, {element} puts a circuit in a board
    useEffect(() => {
        if (target?.to !== 'cabinets') return
        setSearch('')
        setView('front')
        if (target.device && world.devices.has(target.device)) return select({device: target.device, output: target.output || null}, null, true)
        if (!target.element) return
        const sheet = world.nodes.get(target.element)?.page.id,
            home = cabinets.find((one) => one.sheets?.includes(sheet)) || cabinet
        if (!home) return
        open(home.id)
        setEditing(true)
        const device = deviceFor(world.nodes.get(target.element).node),
            next = placedDevice(home, device)
        if (!next) return onStatus(t('cabinets.full'))
        setProject((current) => withCabinet(current, home.id, () => next))
        setSelected({device: device.id, output: null})
    }, [target])
    useHistoryPart('cabinets', {cabinet: cabinet?.id ?? null, view}, {}, (place) => {
        setCabinetId(place.cabinet || '')
        setView(place.view || 'front')
        setSelected(null)
    })
    const drop = (id, row, mod) => {
        if (!droppedDevice(cabinet, id, row, mod)) return onStatus(t('cabinets.noRoom'))
        setProject((current) => withCabinet(current, cabinet.id, (one) => droppedDevice(one, id, row, mod) || one))
        // (on a small screen its panel would cover the board, while somebody is putting it in order)
        setSelected(narrow ? null : {device: id, output: null})
    }
    const dialogs = (
        <>
            {setup && (
                <CabinetSetup
                    key={setup === 'new' ? 'new' : cabinet.id}
                    project={project}
                    setProject={setProject}
                    cabinet={setup === 'new' ? null : cabinet}
                    onStatus={onStatus}
                    onClose={() => setSetup(null)}
                    onDone={(id) => {
                        setSetup(null)
                        if (id && id !== cabinet?.id) open(id), setEditing(true)
                        if (!id) setSelected(null), open('')
                    }}
                />
            )}
            {adding && (
                <AddDevice
                    world={world}
                    cabinet={cabinet}
                    place={adding === true ? null : adding}
                    onStatus={onStatus}
                    onClose={() => setAdding(null)}
                    onAdd={(next, id) => {
                        setAdding(null)
                        setProject((current) => withCabinet(current, cabinet.id, () => next))
                        setSelected({device: id, output: null})
                    }}
                />
            )}
        </>
    )
    if (!cabinet)
        return (
            <main className="page cabinets" id="page-cabinets">
                <header className="pagehead">
                    <h1>{t('cabinets.title')}</h1>
                </header>
                <div className="card stack" id="cabinets-empty">
                    <p>{t('cabinets.empty')}</p>
                    <button id="cabinet-first" type="button" className="btn go" onClick={() => setSetup('new')}>
                        <Icon name="add" /> {t('cabinets.add')}
                    </button>
                </div>
                {dialogs}
            </main>
        )
    const panel = chosen && <DevicePanel key={chosen.device.id} world={world} cabinet={chosen.cabinet} device={chosen.device} output={selected.output} editing={editing} setProject={setProject} onSelect={(next, holder) => select(next, holder, true)} onNavigate={onNavigate} onStatus={onStatus} />,
        title = chosen && [deviceView(world, chosen.cabinet, chosen.device).name || t('cabinets.kinds.' + chosen.device.kind), (chosen.device.outputs || []).find((output) => output.id === selected.output)?.code].filter(Boolean).join(' '),
        model = modelOf(cabinet),
        addButton = (
            <button id="cabinet-add" type="button" className="btn small quiet" onClick={() => setSetup('new')}>
                <Icon name="add" /> {t('cabinets.add')}
            </button>
        ),
        partButton = (index, label) => (
            <button key={label} id={'cabinet-part-' + (index === null ? 'all' : index + 1)} type="button" className={part === index ? 'on' : ''} aria-pressed={part === index} onClick={() => (setPart(index), setZoom(1))}>
                {label}
            </button>
        )
    return (
        <main className="page cabinets" id="page-cabinets">
            <header className="spread pagehead">
                <div>
                    <h1>{t('cabinets.title')}</h1>
                    {!narrow && <p className="soft">{t('cabinets.lead')}</p>}
                </div>
                <div className="cluster">
                    <div className="segments scrolls" role="group" aria-label={t('cabinets.title')}>
                        {cabinets.map((one) => (
                            <button key={one.id} id={'cabinet-' + one.id} type="button" className={one.id === cabinet.id ? 'on' : ''} aria-pressed={one.id === cabinet.id} onClick={() => (open(one.id), setSelected(null))}>
                                {one.name}
                            </button>
                        ))}
                    </div>
                    {!narrow && addButton}
                </div>
            </header>
            <div className="cabinet-bar">
                <label className="searchfield">
                    <Icon name="search" size={17} />
                    <input id="cabinets-search" type="search" value={search} placeholder={t('cabinets.search')} aria-label={t('cabinets.search')} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <div className="segments" role="group" aria-label={t('cabinets.views.label')}>
                    {['front', 'modules'].map((name) => (
                        <button key={name} id={'cabinets-view-' + name} type="button" className={view === name ? 'on' : ''} aria-pressed={view === name} onClick={() => setView(name)}>
                            {t('cabinets.views.' + name)}
                        </button>
                    ))}
                </div>
                <label className="colourchoice" title={t('cabinets.colours.label')}>
                    <span>{t('cabinets.colours.label')}</span>
                    <select id="cabinets-colours" aria-label={t('cabinets.colours.label')} value={mode} onChange={(event) => (setMode(event.target.value), writeSetting(COLOUR_KEY, event.target.value))}>
                        {COLOUR_MODES.map((name) => (
                            <option key={name} value={name}>
                                {t('cabinets.colours.' + name)}
                            </option>
                        ))}
                    </select>
                </label>
                <button id="cabinets-edit" type="button" className={'btn small' + (editing ? ' go' : '')} aria-label={t(editing ? 'cabinets.done' : 'cabinets.edit')} aria-pressed={editing} onClick={() => (setEditing(!editing), setView('front'))}>
                    <Icon name={editing ? 'check' : 'edit'} /> <span>{t(editing ? 'cabinets.done' : 'cabinets.edit')}</span>
                </button>
            </div>
            {search.trim() && (
                <section className="card stack searchhits" id="cabinet-hits">
                    <p className="soft">{hits.length ? counted(t, 'cabinets.found', hits.length) : t('cabinets.noneFound')}</p>
                    {hits.slice(0, MOST_HITS).map((hit) => (
                        <button
                            key={hit.device.id + hit.output}
                            type="button"
                            className="hit"
                            data-hit={hit.device.id}
                            onClick={() => {
                                setSearch('')
                                setView('front')
                                select({device: hit.device.id, output: hit.output}, hit.cabinet.id, true)
                            }}
                        >
                            <b>{hit.name || t('cabinets.kinds.' + hit.device.kind)}</b>
                            <span>{hit.detail}</span>
                            <small className="soft">{placeName({cabinet: hit.cabinet, device: hit.device})}</small>
                        </button>
                    ))}
                </section>
            )}
            {view === 'modules' ? (
                <>
                    {cabinets.length > 1 && (
                        <label className="checkfield">
                            <input id="cabinets-everywhere" type="checkbox" checked={everywhere} onChange={(event) => setEverywhere(event.target.checked)} />
                            {t('cabinets.allCabinets')}
                        </label>
                    )}
                    <Modules world={world} cabinets={everywhere ? cabinets : [cabinet]} selected={selected} onPick={(next) => (setView('front'), select({device: next.device, output: next.output || null}, null, true))} onShow={(place) => (setView('front'), select({device: place.device.id, output: null}, place.cabinet.id, true))} />
                </>
            ) : (
                <div className="cabinet-work">
                    <div className="stack cabinet-main">
                        <div className="spread">
                            {parts.length > 1 ? (
                                <div className="segments" role="group" aria-label={t('cabinets.rowsLabel')}>
                                    {partButton(null, t('cabinets.whole'))}
                                    {parts.map((piece, index) => partButton(index, narrow ? `${piece.from + 1}–${piece.to}` : t('cabinets.part', {from: piece.from + 1, to: piece.to})))}
                                </div>
                            ) : (
                                <span />
                            )}
                            <span className="soft num">{t('cabinets.freeIn', {count: String(freeModules(cabinet)).replace('.', ',')})}</span>
                        </div>
                        {editing && (
                            <div className="cluster editbar">
                                <p className="soft">{t('cabinets.editHint')}</p>
                                <button id="cabinet-add-device" type="button" className="btn small" onClick={() => setAdding(true)}>
                                    <Icon name="add" /> {t('cabinets.addDevice')}
                                </button>
                                <button id="cabinet-settings" type="button" className="btn small" onClick={() => setSetup('edit')}>
                                    <Icon name="tools" /> {t('cabinets.settings')}
                                </button>
                                {narrow && addButton}
                            </div>
                        )}
                        <div className="cabinet-window">
                            {/* while editing a finger on a device drags it, and beside the devices it moves the board (or the page) */}
                            <ZoomPane zoom={zoom} onZoom={setZoom} onePan={editing ? (event) => !event.target.closest?.('.cab-device') : undefined}>
                                <div style={{width: zoom * 100 + '%'}}>
                                    <CabinetFront
                                        world={world}
                                        cabinet={cabinet}
                                        mode={mode}
                                        part={shownPart}
                                        selected={chosen?.cabinet.id === cabinet.id ? selected : null}
                                        hits={lit}
                                        onPick={select}
                                        edit={editing ? {onDrop: drop, onPlace: setAdding} : null}
                                        onPart={small && parts.length > 1 && !shownPart && zoom <= 1 ? (mod, row) => ((rowToShow.current = row), setPart(Math.max(0, parts.findIndex((piece) => mod < piece.to)))) : null}
                                    />
                                </div>
                            </ZoomPane>
                        </div>
                        <div className="spread">
                            <Legend world={world} cabinet={cabinet} mode={mode} />
                            <div className="cluster">
                                <ZoomControls zoom={zoom} setZoom={setZoom} idPrefix="cabinet-zoom" className="zoomrow" />
                                {!restricted && (
                                    <>
                                        <button id="cabinet-print" type="button" className="btn small" onClick={() => onPrint('print', cabinet.id, mode)}>
                                            <Icon name="print" /> {t('cabinets.print')}
                                        </button>
                                        <button id="cabinet-pdf" type="button" className="btn small" onClick={() => onPrint('pdf', cabinet.id, mode)}>
                                            <Icon name="pdf" /> {t('cabinets.pdf')}
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                    {!narrow && (
                        <aside className="card detailpane" id="device-panel">
                            {panel ? (
                                <>
                                    <header className="spread">
                                        <h2>{title}</h2>
                                        <button id="device-close" type="button" className="iconbtn" title={t('common.close')} aria-label={t('common.close')} onClick={() => setSelected(null)}>
                                            <Icon name="close" size={18} />
                                        </button>
                                    </header>
                                    {panel}
                                </>
                            ) : (
                                <div className="stack">
                                    <h2>{cabinet.name}</h2>
                                    <p className="soft">{[cabinet.place, model && `${model.brand} ${model.name}`, t('cabinets.layout', {rows: cabinet.rows, modules: cabinet.fields.join(' + ')})].filter(Boolean).join(' · ')}</p>
                                    {cabinet.note && <p>{cabinet.note}</p>}
                                    <p className="soft">{t('cabinets.choose')}</p>
                                    {editing && <UnplacedList world={world} cabinet={cabinet} onChoose={(id) => {
                                        const device = deviceFor(world.nodes.get(id).node),
                                            next = placedDevice(cabinet, device)
                                        if (!next) return onStatus(t('cabinets.full'))
                                        setProject((current) => withCabinet(current, cabinet.id, () => next))
                                        setSelected({device: device.id, output: null})
                                    }} />}
                                </div>
                            )}
                        </aside>
                    )}
                </div>
            )}
            {narrow && panel && view === 'front' && !search.trim() && (
                <Overlay id="device-panel" side title={title} onClose={() => setSelected(null)}>
                    {panel}
                </Overlay>
            )}
            {dialogs}
        </main>
    )
}
