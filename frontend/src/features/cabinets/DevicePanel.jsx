// SPDX-License-Identifier: AGPL-3.0-only
// What is known about the device that was chosen in a board: its diagram, the way of the current to it, and the way to its circuit, the schema and the
// plan. While editing everything about it can be changed here.
import Icon from '../../components/Icon.jsx'
import {useTranslation} from '../../i18n/I18nProvider.jsx'
import {CABINET_LIMITS, cabinetsOf, changedDevice, changedOutput, CONTROL_ELEMENTS, countedPlace, DEVICE_KIND_ORDER, DEVICE_KINDS, deviceWidth, droppedDevice, MAX_OUTPUTS, MODULE_TYPES, newDevice, outputsOf, PHASES, placedDevice, withCabinet, withDeviceToCabinet, withoutDevices} from '../../model/cabinets.js'
import {branchesOf, CABINET_COLOURS, deviceView, linkChoices, pathTo} from '../../model/cabinetView.js'
import {LineField, TextField} from '../circuits/CircuitDetail.jsx'
import {StatusChip} from '../circuits/parts.jsx'
import {DeviceDiagramPicture, placeName} from './DeviceDiagram.jsx'

/** A list of elements of the eendraadschema, per sheet. The ones that are in a board already are said to be so. */
export function ElementSelect({id, world, types, value, empty, onChange, contactors = null}) {
    const {t} = useTranslation(),
        gone = value && !world.nodes.has(value) && !world.devices.has(value)
    return (
        <select id={id} value={value || ''} onChange={(event) => onChange(event.target.value)}>
            <option value="">{empty}</option>
            {gone && <option value={value}>{t('cabinets.gone')}</option>}
            {contactors?.length > 0 && (
                <optgroup label={t('cabinets.fields.contactors')}>
                    {contactors.map(({cabinet, device}) => (
                        <option key={device.id} value={device.id}>
                            {[deviceView(world, cabinet, device).name || t('cabinets.kinds.' + device.kind), placeName({cabinet, device})].join(' · ')}
                        </option>
                    ))}
                </optgroup>
            )}
            {linkChoices(world, types).map(({page, elements}) => (
                <optgroup key={page} label={page}>
                    {elements.map((element) => (
                        <option key={element.id} value={element.id}>
                            {element.name + (element.placed && element.id !== value ? ' ✓' : '')}
                        </option>
                    ))}
                </optgroup>
            ))}
        </select>
    )
}

const numberOf = (text) => Number(String(text).replace(',', '.'))

function DeviceForm({world, cabinet, device, setProject, onStatus, onSelect}) {
    const {t} = useTranslation(),
        // a change that does not fit in the board is not made, and says so
        change = (patch) => {
            const next = changedDevice(cabinet, device.id, patch)
            if (!next) return onStatus(t('cabinets.noRoom'))
            setProject((project) => withCabinet(project, cabinet.id, (current) => changedDevice(current, device.id, patch) || current))
        },
        // on another row: the free place nearest to where it is now
        toRow = (to) => {
            if (!droppedDevice(cabinet, device.id, to, device.mod)) return onStatus(t('cabinets.noRoom'))
            setProject((project) => withCabinet(project, cabinet.id, (current) => droppedDevice(current, device.id, to, device.mod) || current))
        },
        outputs = device.outputs || [],
        setOutput = (id, patch) => change({outputs: changedOutput(device, id, patch).outputs}),
        contactors = [...world.devices.values()].filter((other) => ['contactor', 'dimmer', 'relay'].includes(other.device.kind)),
        types = [...DEVICE_KINDS[device.kind].elements, ...(['contactor', 'relay', 'dimmer', 'timer'].includes(device.kind) ? ['lichtpunt', 'trafo'] : [])],
        {row, place} = countedPlace(device),
        field = (name) => 'device-' + name,
        setType = (type) => {
            const known = MODULE_TYPES[type]
            change({type, ...(device.kind === 'module' && known ? {w: known.w, outputs: outputsOf(known.outputs, outputs)} : {})})
        },
        duplicate = () => {
            // (what it is linked to belongs to the one that is there)
            const {node: _node, row: _row, mod: _mod, outputs: old, ...rest} = device,
                copy = newDevice(device.kind, {...rest, id: undefined, ...(old ? {outputs: outputsOf(old.length)} : {})}),
                made = {...copy, id: newDevice('other').id},
                next = placedDevice(cabinet, made, device.loose ? null : {row: device.row, mod: device.mod + deviceWidth(device)}) || placedDevice(cabinet, made)
            if (!next) return onStatus(t('cabinets.full'))
            setProject((project) => withCabinet(project, cabinet.id, () => next))
            onSelect({device: made.id, output: null})
        }
    return (
        <section className="stack deviceform" id="device-form">
            {types.length > 0 && (
                <label className="field">
                    {t('cabinets.fields.element')}
                    <ElementSelect id={field('element')} world={world} types={types} value={device.node} empty={t('cabinets.fields.noElement')} onChange={(node) => change({node})} />
                </label>
            )}
            <div className="pair">
                <label className="field">
                    {t('cabinets.fields.name')}
                    <LineField id={field('name')} value={device.name || ''} placeholder={t('cabinets.fields.nameHint')} maxLength={60} onDone={(name) => change({name})} />
                </label>
                <label className="field">
                    {t('cabinets.fields.spec')}
                    <LineField id={field('spec')} value={device.spec || ''} placeholder={deviceView(world, cabinet, device).spec || t('cabinets.fields.specHint')} maxLength={40} onDone={(spec) => change({spec})} />
                </label>
                <label className="field">
                    {t('cabinets.fields.kind')}
                    <select id={field('kind')} value={device.kind} onChange={(event) => change({kind: event.target.value})}>
                        {DEVICE_KIND_ORDER.map((kind) => (
                            <option key={kind} value={kind}>
                                {t('cabinets.kinds.' + kind)}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="field">
                    {t('cabinets.fields.type')}
                    <LineField id={field('type')} value={device.type || ''} list="module-types" placeholder={t('cabinets.fields.typeHint')} maxLength={40} onDone={setType} />
                    <datalist id="module-types">
                        {Object.keys(MODULE_TYPES).map((type) => (
                            <option key={type} value={type} />
                        ))}
                    </datalist>
                </label>
                <label className="field">
                    {t('cabinets.fields.cabinet')}
                    <select
                        id={field('cabinet')}
                        value={cabinet.id}
                        onChange={(event) => {
                            const target = event.target.value
                            if (!withDeviceToCabinet(world.project, device.id, target)) return onStatus(t('cabinets.full'))
                            setProject((project) => withDeviceToCabinet(project, device.id, target) || project)
                            onSelect({device: device.id, output: null}, target)
                        }}
                    >
                        {cabinetsOf(world.project).map((one) => (
                            <option key={one.id} value={one.id}>
                                {one.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="field">
                    {t('cabinets.fields.width')}
                    <LineField id={field('width')} inputMode="decimal" value={String(deviceWidth(device))} onDone={(text) => numberOf(text) >= 0.5 && numberOf(text) <= 48 && change({w: Math.round(numberOf(text) * 2) / 2})} />
                </label>
                {!device.loose && (
                    <>
                        <label className="field">
                            {t('cabinets.fields.row')}
                            <select id={field('row')} value={row} onChange={(event) => toRow(Number(event.target.value) - 1)}>
                                {Array.from({length: Math.min(cabinet.rows, CABINET_LIMITS.rows[1])}, (_, index) => (
                                    <option key={index} value={index + 1}>
                                        {index + 1}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="field">
                            {t('cabinets.fields.place')}
                            <LineField id={field('place')} inputMode="decimal" value={String(place + (device.mod % 1))} onDone={(text) => numberOf(text) >= 1 && change({mod: Math.round(numberOf(text) * 2) / 2 - 1})} />
                        </label>
                    </>
                )}
                {['main', 'rcd', 'mcb', 'rcbo', 'fuse'].includes(device.kind) && deviceWidth(device) < 4 && (
                    <label className="field">
                        {t('cabinets.fields.phase')}
                        <select id={field('phase')} value={device.phase || ''} onChange={(event) => change({phase: event.target.value})}>
                            <option value="">{t('cabinets.fields.noPhase')}</option>
                            {PHASES.map((phase) => (
                                <option key={phase} value={phase}>
                                    {phase}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                {device.kind === 'module' && (
                    <label className="field">
                        {t('cabinets.fields.outputs')}
                        <select id={field('outputs')} value={outputs.length} onChange={(event) => change({outputs: outputsOf(Number(event.target.value), outputs)})}>
                            {Array.from({length: MAX_OUTPUTS + 1}, (_, count) => (
                                <option key={count} value={count}>
                                    {count}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
            </div>
            {outputs.map((output, index) => (
                <fieldset key={output.id} className="outputfields" data-output={output.id}>
                    <LineField id={`output-${index + 1}-code`} aria-label={t('cabinets.fields.output')} value={output.code} maxLength={12} onDone={(code) => code && change({outputs: outputs.map((one) => (one.id === output.id ? {...one, code} : one))})} />
                    <ElementSelect
                        id={`output-${index + 1}-target`}
                        world={world}
                        types={[...CONTROL_ELEMENTS, 'trafo', 'lichtpunt']}
                        contactors={contactors}
                        value={output.device || output.node}
                        empty={t('cabinets.fields.outputNothing')}
                        onChange={(target) => setOutput(output.id, world.devices.has(target) ? {device: target, node: undefined} : {node: target || undefined, device: undefined})}
                    />
                    <LineField id={`output-${index + 1}-name`} aria-label={t('cabinets.fields.outputName')} placeholder={t('cabinets.fields.outputName')} value={output.name || ''} maxLength={60} onDone={(name) => setOutput(output.id, {name})} />
                    <label className="checkfield">
                        <input id={`output-${index + 1}-unsure`} type="checkbox" checked={!!output.unsure} onChange={(event) => setOutput(output.id, {unsure: event.target.checked})} />
                        {t('cabinets.unsure')}
                    </label>
                </fieldset>
            ))}
            {(device.kind === 'module' || (DEVICE_KINDS[device.kind].elements.includes('relais') && !device.node)) && (
                <label className="field">
                    {t('cabinets.fields.feed')}
                    <ElementSelect id={field('feed')} world={world} types={['kring']} value={device.feed} empty={t(device.kind === 'module' ? 'cabinets.fields.noFeed' : 'cabinets.fields.outputNothing')} onChange={(feed) => change({feed})} />
                </label>
            )}
            <div className="cluster">
                {['unsure', 'off', 'loose'].map((name) => (
                    <label key={name} className="checkfield">
                        <input id={field(name)} type="checkbox" checked={!!device[name]} onChange={(event) => change({[name]: event.target.checked})} />
                        {t('cabinets.fields.' + name)}
                    </label>
                ))}
            </div>
            <TextField id={field('note')} label={t('cabinets.fields.note')} value={device.note || ''} onDone={(note) => change({note: note.slice(0, 500)})} />
            <div className="cluster">
                <button id="device-duplicate" type="button" className="btn small" onClick={duplicate}>
                    <Icon name="duplicate" /> {t('cabinets.duplicate')}
                </button>
                <button
                    id="device-remove"
                    type="button"
                    className="btn small danger"
                    onClick={() => {
                        onSelect(null)
                        setProject((project) => withoutDevices(project, [device.id]))
                    }}
                >
                    <Icon name="delete" /> {t('cabinets.remove')}
                </button>
            </div>
        </section>
    )
}

export default function DevicePanel({world, cabinet, device, output: outputId, editing, setProject, onSelect, onNavigate, onStatus}) {
    const {t} = useTranslation(),
        view = deviceView(world, cabinet, device),
        output = view.outputs.find((one) => one.id === outputId) || null,
        // what the chosen output, or else the device itself, is in the eendraadschema
        element = output ? output.node : device.node || view.circuits[0],
        circuit = output ? output.circuit || world.nodes.get(output.node)?.circuit?.id : view.circuit?.id || view.circuits[0],
        row = world.rowOf.get(circuit),
        found = world.nodes.get(element),
        way = element ? pathTo(world, element) : [],
        loads = output ? output.loads : view.loads,
        sheet = loads.map((load) => world.pointInfo.get(load.id)?.places?.[0]?.page).find((page) => page !== undefined),
        pick = (target) => onSelect({device: target.device, output: target.output || null}, world.devices.get(target.device)?.cabinet.id)
    return (
        <div className="stack devicepanel">
            <div className="cluster">
                <span className="chip kindchip" style={{'--kind': CABINET_COLOURS[output ? output.colour : view.colour]}}>
                    {t('cabinets.kinds.' + device.kind)}
                </span>
                {row && !row.feeder && <StatusChip row={row} withDate />}
                {(device.unsure || output?.unsure) && (
                    <span className="chip assumed">
                        <Icon name="question" size={13} /> {t('cabinets.unsure')}
                    </span>
                )}
            </div>
            <p className="soft">{[placeName({cabinet, device}), device.type, view.spec, view.phase].filter(Boolean).join(' · ')}</p>
            {device.note && !editing && (
                <div className="knownnote">
                    <Icon name="note" size={18} />
                    <span>{device.note}</span>
                </div>
            )}
            {editing && <DeviceForm key={device.id} world={world} cabinet={cabinet} device={device} setProject={setProject} onStatus={onStatus} onSelect={onSelect} />}
            <section className="stack">
                <h3>{t(branchesOf(world, view).length || !view.circuits.length ? 'cabinets.behind' : 'cabinets.fedBy')}</h3>
                {view.outputs.length || view.loads.length || view.circuits.length || view.drivers.length || device.node ? <DeviceDiagramPicture world={world} cabinet={cabinet} device={device} selected={outputId ? {device: device.id, output: outputId} : null} onPick={pick} /> : <p className="soft">{t('cabinets.nothingBehind')}</p>}
            </section>
            {way.length > 1 && (
                <section className="stack">
                    <h3>{t('cabinets.way')}</h3>
                    <ol className="way" id="device-way">
                        {way.map((step) => (
                            <li key={step.id} className={step.place?.device.id === device.id ? 'here' : ''}>
                                {step.place ? (
                                    <button type="button" className="linklike" onClick={() => pick({device: step.place.device.id, output: step.place.output?.id})}>
                                        <b>{step.name || t('cabinets.noName')}</b>
                                        <small className="soft">{placeName(step.place, cabinet)}</small>
                                    </button>
                                ) : (
                                    <span>{step.name}</span>
                                )}
                            </li>
                        ))}
                    </ol>
                </section>
            )}
            <div className="cluster">
                {circuit && (
                    <button id="device-to-circuit" type="button" className="btn" onClick={() => onNavigate({to: 'circuits', circuit})}>
                        <Icon name="list" /> {t('cabinets.openCircuit')}
                    </button>
                )}
                {found && (
                    <button id="device-to-schema" type="button" className="btn" onClick={() => onNavigate({to: 'schema', page: world.project.een.indexOf(found.page), node: element})}>
                        <Icon name="schema" /> {t('circuits.showInSchema')}
                    </button>
                )}
                {sheet !== undefined && circuit && (
                    <button id="device-to-plan" type="button" className="btn" onClick={() => onNavigate({to: 'plan', page: sheet, circuit})}>
                        <Icon name="plan" /> {t('circuits.showOnPlan')}
                    </button>
                )}
            </div>
        </div>
    )
}
