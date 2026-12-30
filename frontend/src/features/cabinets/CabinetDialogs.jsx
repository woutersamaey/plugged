// SPDX-License-Identifier: AGPL-3.0-only
// The windows of the page Kasten: which board it is (a new one, or one that is there), and what to put on a free place.
import {useState} from 'react'
import Icon from '../../components/Icon.jsx'
import Overlay from '../../components/Overlay.jsx'
import {useTranslation} from '../../i18n/I18nProvider.jsx'
import {CABINET_LIMITS, CABINET_MODELS, cabinetsOf, changedCabinet, DEVICE_KIND_ORDER, deviceFor, firstPlace, deviceWidth, MODULE_TYPES, nearestPlace, newCabinet, newDevice, placedDevice, withCabinet, withCabinetAdded, withCabinetMoved, withoutCabinet} from '../../model/cabinets.js'
import {unplacedOf} from '../../model/cabinetView.js'

const readFields = (text) => {
    const fields = text.split(/[^\d]+/).filter(Boolean).map(Number)
    return fields.length && fields.length <= CABINET_LIMITS.fields[1] && fields.every((field) => field >= CABINET_LIMITS.modules[0] && field <= CABINET_LIMITS.modules[1]) ? fields : null
}

/** A board: which one, its rows and fields, and the sheets of the eendraadschema that are in it. cabinet: null for a new one; onDone(id). */
export function CabinetSetup({project, setProject, cabinet, onDone, onClose, onStatus}) {
    const {t} = useTranslation(),
        [name, setName] = useState(cabinet?.name ?? ''),
        [place, setPlace] = useState(cabinet?.place ?? ''),
        [model, setModel] = useState(cabinet?.model ?? ''),
        [rows, setRows] = useState(String(cabinet?.rows ?? 3)),
        [fields, setFields] = useState((cabinet?.fields ?? [12]).join(' + ')),
        [sheets, setSheets] = useState(cabinet?.sheets ?? []),
        [note, setNote] = useState(cabinet?.note ?? ''),
        size = CABINET_MODELS[model]?.size,
        list = cabinetsOf(project),
        index = cabinet ? list.findIndex((one) => one.id === cabinet.id) : -1,
        read = readFields(fields),
        choose = (key) => {
            setModel(key)
            const known = CABINET_MODELS[key]
            if (known) setRows(String(known.rows)), setFields(known.fields.join(' + '))
        },
        save = () => {
            const values = {name: name.trim() || t('cabinets.noName'), place: place.trim(), model: model || undefined, rows: Math.min(CABINET_LIMITS.rows[1], Math.max(1, Math.round(Number(rows) || 1))), fields: read, sheets, note: note.trim()}
            if (!cabinet) {
                const made = newCabinet(values)
                setProject((current) => withCabinetAdded(current, made))
                return onDone(made.id)
            }
            if (!changedCabinet(cabinet, values)) return onStatus(t('cabinets.fallsOff'))
            setProject((current) => withCabinet(current, cabinet.id, (one) => changedCabinet(one, values) || one))
            onDone(cabinet.id)
        }
    return (
        <Overlay
            id="cabinet-setup"
            title={t(cabinet ? 'cabinets.setup.title' : 'cabinets.setup.newTitle')}
            onClose={onClose}
            footer={
                <button id="cabinet-save" type="button" className="btn go" disabled={!read} onClick={save}>
                    {t(cabinet ? 'cabinets.setup.save' : 'cabinets.setup.create')}
                </button>
            }
        >
            <div className="stack">
                <div className="pair">
                    <label className="field">
                        {t('cabinets.setup.name')}
                        <input id="cabinet-name" value={name} maxLength={60} placeholder={t('cabinets.setup.nameHint')} onChange={(event) => setName(event.target.value)} />
                    </label>
                    <label className="field">
                        {t('cabinets.setup.place')}
                        <input id="cabinet-place" value={place} maxLength={60} onChange={(event) => setPlace(event.target.value)} />
                    </label>
                </div>
                <label className="field">
                    {t('cabinets.setup.model')}
                    <select id="cabinet-model" value={model} onChange={(event) => choose(event.target.value)}>
                        <option value="">{t('cabinets.setup.own')}</option>
                        {Object.entries(CABINET_MODELS).map(([key, known]) => (
                            <option key={key} value={key}>
                                {known.brand} {known.name} ({t('cabinets.layout', {rows: known.rows, modules: known.fields.join(' + ')})})
                            </option>
                        ))}
                    </select>
                    {size && <small className="soft">{t('cabinets.setup.size', {width: size[0], height: size[1], depth: size[2]}) + (CABINET_MODELS[model].article ? ' · ' + CABINET_MODELS[model].article : '')}</small>}
                </label>
                <div className="pair">
                    <label className="field">
                        {t('cabinets.setup.rows')}
                        <input id="cabinet-rows" inputMode="numeric" value={rows} onChange={(event) => setRows(event.target.value.replace(/\D/g, '').slice(0, 2))} />
                    </label>
                    <label className="field">
                        {t('cabinets.setup.fields')}
                        <input id="cabinet-fields" value={fields} placeholder={t('cabinets.setup.fieldsHint')} onChange={(event) => setFields(event.target.value)} />
                    </label>
                </div>
                {!read && <p className="problem">{t('cabinets.setup.fieldsWrong')}</p>}
                <fieldset className="stack sheetchoice">
                    <legend>{t('cabinets.setup.sheets')}</legend>
                    {project.een.map((page) => (
                        <label key={page.id} className="checkfield">
                            <input type="checkbox" data-sheet={page.id} checked={sheets.includes(page.id)} onChange={(event) => setSheets(event.target.checked ? [...sheets, page.id] : sheets.filter((id) => id !== page.id))} />
                            {page.name}
                        </label>
                    ))}
                </fieldset>
                <label className="field">
                    {t('cabinets.fields.note')}
                    <textarea id="cabinet-note" rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
                </label>
                {cabinet && (
                    <div className="cluster">
                        <button id="cabinet-earlier" type="button" className="btn small" disabled={index <= 0} onClick={() => setProject((current) => withCabinetMoved(current, cabinet.id, -1))}>
                            <Icon name="earlier" /> {t('cabinets.earlier')}
                        </button>
                        <button id="cabinet-later" type="button" className="btn small" disabled={index >= list.length - 1} onClick={() => setProject((current) => withCabinetMoved(current, cabinet.id, 1))}>
                            {t('cabinets.later')} <Icon name="later" />
                        </button>
                        <button
                            id="cabinet-remove"
                            type="button"
                            className="btn small danger"
                            onClick={() => {
                                if (!window.confirm(t('cabinets.setup.removeConfirm', {name: cabinet.name, count: cabinet.devices.length}))) return
                                setProject((current) => withoutCabinet(current, cabinet.id))
                                onDone(null)
                            }}
                        >
                            <Icon name="delete" /> {t('cabinets.setup.remove')}
                        </button>
                    </div>
                )}
            </div>
        </Overlay>
    )
}

/** What of the schema has no place in this board yet, as a list to put on it one by one. */
export function UnplacedList({world, cabinet, onChoose}) {
    const {t} = useTranslation(),
        list = unplacedOf(world, cabinet)
    if (!(cabinet.sheets || []).length) return null
    return (
        <section className="stack" id="cabinet-unplaced">
            <h3>{t('cabinets.unplaced.title')}</h3>
            <p className="soft">{t(list.length ? 'cabinets.unplaced.lead' : 'cabinets.unplaced.none')}</p>
            <div className="choices">
                {list.map((element) => (
                    <button key={element.id} type="button" className="btn small" data-element={element.id} onClick={() => onChoose(element.id)}>
                        <Icon name="add" /> {[element.name || t('cabinets.noName'), element.spec].filter(Boolean).join(' · ')}
                    </button>
                ))}
            </div>
        </section>
    )
}

/** Something on a free place: a circuit or differential of the schema, or anything else. place: {row, mod} or null (the first free place). */
export function AddDevice({world, cabinet, place, onAdd, onClose, onStatus}) {
    const {t} = useTranslation(),
        spot = place && nearestPlace(cabinet, place.row, place.mod, 0.5) !== null ? place : null,
        add = (device) => {
            // on the place itself when it fits there, else the nearest one on that row, else anywhere
            const next = (spot && placedDevice(cabinet, device, spot)) || (firstPlace(cabinet, deviceWidth(device)) && placedDevice(cabinet, device))
            if (!next) return onStatus(t('cabinets.full'))
            onAdd(next, device.id)
        }
    return (
        <Overlay id="add-device" side title={t('cabinets.addDevice')} onClose={onClose}>
            <div className="stack wide">
                {spot && <p className="soft">{t('cabinets.chosenPlace', {place: t('cabinets.at', {row: spot.row + 1, place: Math.floor(spot.mod) + 1})})}</p>}
                <UnplacedList world={world} cabinet={cabinet} onChoose={(id) => add(deviceFor(world.nodes.get(id).node))} />
                <section className="stack">
                    <h3>{t('cabinets.otherDevice')}</h3>
                    <div className="choices">
                        {DEVICE_KIND_ORDER.filter((kind) => kind !== 'module').map((kind) => (
                            <button key={kind} type="button" className="btn small" data-kind={kind} onClick={() => add(newDevice(kind))}>
                                {t('cabinets.kinds.' + kind)}
                            </button>
                        ))}
                    </div>
                    <h3>{t('cabinets.kinds.module')}</h3>
                    <div className="choices">
                        {Object.keys(MODULE_TYPES).map((type) => (
                            <button key={type} type="button" className="btn small" data-type={type} onClick={() => add(newDevice('module', {type}))}>
                                {type}
                            </button>
                        ))}
                        <button type="button" className="btn small" data-type="other" onClick={() => add(newDevice('module'))}>
                            {t('cabinets.kinds.other')}
                        </button>
                    </div>
                </section>
            </div>
        </Overlay>
    )
}
