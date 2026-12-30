// SPDX-License-Identifier: AGPL-3.0-only
// The page Kasten: looking something up, the diagram of a device, and putting the devices where they are.
import {act, fireEvent, render, within} from '@testing-library/react'
import CabinetsPage from '../../../features/cabinets/CabinetsPage.jsx'
import CabinetSheet, {CabinetSheets} from '../../../features/cabinets/CabinetSheet.jsx'
import {wrapped} from '../../../features/cabinets/CabinetDrawing.jsx'
import {DeviceDiagramPicture} from '../../../features/cabinets/DeviceDiagram.jsx'
import CircuitDetail from '../../../features/circuits/CircuitDetail.jsx'
import {t} from '../../../i18n/translate.js'
import {cabinetWorld} from '../../../model/cabinetView.js'
import {circuitRows} from '../../../model/circuitRows.js'
import {boardHouse} from '../../fixtures/boards.js'
import {byId, clickId, getById, mount, typeInto} from '../../utils.jsx'

const open = (props = {}, project = boardHouse()) => {
    const onNavigate = vi.fn(),
        onStatus = vi.fn(),
        onPrint = vi.fn(),
        view = mount(CabinetsPage, project, {onNavigate, onStatus, onPrint, narrow: false, restricted: false, target: null, ...props})
    return {...view, onNavigate, onStatus, onPrint}
}
const onRail = (id) => getById('cabinet-front').querySelector(`[data-device="${id}"]`)
const choose = (id) => fireEvent.click(onRail(id))
const devices = (spy, cabinet = 0) => spy.project.cabinets[cabinet].devices
const deviceOf = (spy, id, cabinet = 0) => devices(spy, cabinet).find((device) => device.id === id)
const leave = (id, value) => {
    typeInto(id, value)
    fireEvent.blur(getById(id))
}
const pick = (id, value) => fireEvent.change(getById(id), {target: {value}})

beforeEach(() => localStorage.clear())
afterEach(() => (vi.restoreAllMocks(), vi.unstubAllGlobals()))

describe('looking something up', () => {
    it('shows every device on its place, and what hangs on the one that is chosen', () => {
        const {onNavigate} = open()
        expect(getById('cabinet-front').querySelectorAll('[data-device]')).toHaveLength(7)
        choose('mod')
        const panel = getById('device-panel')
        expect(panel.querySelector('h2').textContent).toBe('VR1')
        expect(panel.querySelectorAll('[data-branch]')).toHaveLength(4)
        expect(panel.textContent).toContain('eettafel')
        expect(panel.textContent).toContain('Eetkamer')
        // what does not belong to it fades
        expect(onRail('ovn')).toBeNull()
        expect(onRail('rcd').getAttribute('opacity')).toBe('1')
        expect(onRail('lost').getAttribute('opacity')).toBe('0.25')
        clickId('device-to-circuit')
        expect(onNavigate).toHaveBeenCalledWith({to: 'circuits', circuit: 'k1'})
        choose('mod')
        expect(getById('device-panel').textContent).toContain(t('cabinets.choose'))
    })
    it('goes from an output to its contactor, along the way of the current, and to the plan', () => {
        const {onNavigate} = open()
        fireEvent.click(onRail('mod').querySelector('[data-output="oa"]'))
        expect(getById('device-panel').querySelector('h2').textContent).toBe('VR1 A')
        clickId('device-to-plan')
        expect(onNavigate).toHaveBeenCalledWith({to: 'plan', page: 0, circuit: 'k1'})
        clickId('device-to-schema')
        expect(onNavigate).toHaveBeenLastCalledWith({to: 'schema', page: 0, node: 'r1'})
        fireEvent.click(getById('device-panel').querySelector('[data-branch="ob"]'))
        expect(getById('device-panel').querySelector('h2').textContent).toBe('terras')
        fireEvent.click(within(getById('device-way')).getAllByRole('button')[0])
        expect(getById('device-panel').querySelector('h2').textContent).toBe('Net')
        clickId('device-close')
        expect(byId('device-close')).toBeNull()
    })
    it('finds a lamp in whichever board it is', () => {
        open()
        typeInto('cabinets-search', 'oven')
        const hit = getById('cabinet-hits').querySelector('[data-hit="ovn"]')
        expect(hit.textContent).toContain('Kast berging')
        fireEvent.click(hit)
        expect(getById('cabinets-search').value).toBe('')
        expect(getById('cabinet-c2').getAttribute('aria-pressed')).toBe('true')
        expect(onRail('ovn')).not.toBeNull()
        typeInto('cabinets-search', 'zwembad')
        expect(getById('cabinet-hits').textContent).toBe(t('cabinets.noneFound'))
    })
    it('shows all modules as diagrams, of this board or of all', () => {
        open()
        clickId('cabinets-view-modules')
        expect(getById('cabinet-modules').querySelectorAll('[data-module]')).toHaveLength(2)
        clickId('cabinets-everywhere')
        fireEvent.click(getById('cabinet-modules').querySelector('[data-module="lost"] .linklike'))
        expect(getById('device-panel').querySelector('h2').textContent).toBe('Los')
        clickId('cabinet-c2')
        clickId('cabinets-view-modules')
        clickId('cabinets-everywhere')
        expect(byId('cabinet-modules')).toBeNull()
    })
    it('remembers the colours, and prints the board in them', () => {
        const {onPrint, unmount} = open()
        pick('cabinets-colours', 'group')
        expect(getById('cabinet-legend').textContent).toContain('D1')
        clickId('cabinet-pdf')
        expect(onPrint).toHaveBeenCalledWith('pdf', 'c1', 'group')
        clickId('cabinet-print')
        expect(onPrint).toHaveBeenLastCalledWith('print', 'c1', 'group')
        unmount()
        open({restricted: true})
        expect(getById('cabinets-colours').value).toBe('group')
        expect(byId('cabinet-pdf')).toBeNull()
    })
    it('on a phone a tap on the whole board goes to that part, and a device opens over it', () => {
        vi.stubGlobal('innerWidth', 390)
        open({narrow: true})
        const shown = []
        SVGElement.prototype.scrollIntoView = function () {
            shown.push(this.getAttribute('data-row'))
        }
        choose('mod')
        expect(byId('device-panel')).toBeNull()
        expect(getById('cabinet-part-1').getAttribute('aria-pressed')).toBe('true')
        // the row that was tapped stays in sight
        expect(shown).toEqual(['1'])
        delete SVGElement.prototype.scrollIntoView
        choose('mcb')
        expect(getById('device-panel').getAttribute('role')).toBe('dialog')
        clickId('device-panel-close')
        expect(byId('device-panel')).toBeNull()
        clickId('cabinet-part-2')
        // twelve modules of 20 units and the plastic between the fields further
        expect(getById('cabinet-front').getAttribute('viewBox').startsWith('286 ')).toBe(true)
        clickId('cabinet-part-all')
        fireEvent.click(getById('cabinet-front'), {clientX: 0, clientY: 0})
        expect(getById('cabinet-part-1').getAttribute('aria-pressed')).toBe('true')
    })
})

describe('from a circuit', () => {
    it('shows the breaker of a circuit in its board', () => {
        open({target: {to: 'cabinets', device: 'ovn', at: 1}})
        expect(getById('device-panel').querySelector('h2').textContent).toContain('Oven')
        expect(getById('cabinet-c2').getAttribute('aria-pressed')).toBe('true')
    })
    it('puts a circuit without a place in the board of its sheet', () => {
        const {spy} = open({target: {to: 'cabinets', element: 'k5', at: 1}})
        expect(devices(spy, 1).at(-1)).toMatchObject({node: 'k5', kind: 'mcb', row: 0, mod: 5, w: 2})
        expect(byId('device-form')).not.toBeNull()
    })
    it('has the row of the board on the page of the circuit, or the way to put it there', () => {
        const detail = (id) => {
            const project = boardHouse(),
                onNavigate = vi.fn()
            return {...mount(CircuitDetail, project, {row: circuitRows(project).find((row) => row.id === id), issues: [], onNavigate, onTest: vi.fn(), userName: 'Jan'}), onNavigate}
        }
        const {onNavigate, unmount} = detail('k2')
        expect(byId('circuit-rail')).toBeNull()
        fireEvent.click(getById('circuit-in-board').querySelector('svg'))
        expect(onNavigate).toHaveBeenCalledWith({to: 'cabinets', device: 'out'})
        unmount()
        const {onNavigate: next} = detail('k3')
        expect(byId('circuit-in-board')).toBeNull()
        clickId('circuit-place')
        expect(next).toHaveBeenCalledWith({to: 'cabinets', element: 'k3'})
    })
})

describe('changing a board', () => {
    // (jsdom has no layout: a drawing of 1 unit per pixel)
    const edit = (props) => {
        const view = open(props)
        clickId('cabinets-edit')
        return view
    }
    const press = (type, element, x, y) => fireEvent(element, new MouseEvent(type, {bubbles: true, clientX: x, clientY: y}))
    it('drags a device to another row; a small move is only a click', () => {
        const {spy} = edit()
        press('pointerdown', onRail('mcb'), 150, 60)
        press('pointermove', onRail('mcb'), 152, 61)
        press('pointerup', onRail('mcb'), 152, 61)
        expect(deviceOf(spy, 'mcb')).toMatchObject({row: 0, mod: 6})
        press('pointerdown', onRail('mcb'), 150, 60)
        press('pointermove', onRail('mcb'), 320, 280)
        act(() => press('pointerup', onRail('mcb'), 320, 280))
        expect(deviceOf(spy, 'mcb')).toMatchObject({row: 2, mod: 12})
    })
    it('moves with the arrow keys, over what is beside it', () => {
        const {spy, onStatus} = edit()
        fireEvent.keyDown(onRail('mcb'), {key: 'ArrowRight'})
        expect(deviceOf(spy, 'mcb').mod).toBe(7)
        fireEvent.keyDown(onRail('mcb'), {key: 'ArrowDown'})
        expect(deviceOf(spy, 'mcb')).toMatchObject({row: 1, mod: 7})
        fireEvent.keyDown(onRail('rcd'), {key: 'ArrowLeft'})
        expect(deviceOf(spy, 'rcd').mod).toBe(4)
        expect(onStatus).not.toHaveBeenCalled()
        fireEvent.keyDown(onRail('con'), {key: 'Enter'})
        expect(byId('device-form')).not.toBeNull()
    })
    it('puts something on the place that was clicked', () => {
        const {spy} = edit()
        // on the plastic between the fields: nothing
        press('click', getById('cabinet-front'), 22 + 13 * 20, 60)
        expect(byId('add-device')).toBeNull()
        press('click', getById('cabinet-front'), 22 + 46 + 20 * 20 + 5, 60)
        const window_ = getById('add-device')
        expect(window_.textContent).toContain(t('cabinets.at', {row: 1, place: 21}))
        fireEvent.click(window_.querySelector('[data-type="VMB2BLE"]'))
        expect(devices(spy).at(-1)).toMatchObject({kind: 'module', type: 'VMB2BLE', row: 0, mod: 20})
        expect(devices(spy).at(-1).outputs).toHaveLength(2)
        clickId('cabinet-add-device')
        fireEvent.click(getById('add-device').querySelector('[data-element="k3"]'))
        expect(devices(spy).at(-1)).toMatchObject({node: 'k3', w: 4, row: 0, mod: 8})
    })
    it('changes everything about a device, and refuses what does not fit', () => {
        const {spy, onStatus} = edit()
        choose('mcb')
        leave('device-name', 'Mijn relais')
        leave('device-spec', 'C10')
        leave('device-note', 'nakijken')
        pick('device-phase', 'L3')
        fireEvent.click(getById('device-unsure'))
        expect(deviceOf(spy, 'mcb')).toMatchObject({name: 'Mijn relais', spec: 'C10', note: 'nakijken', phase: 'L3', unsure: true})
        leave('device-place', '6')
        expect(onStatus).toHaveBeenCalledWith(t('cabinets.noRoom'))
        leave('device-place', '9')
        leave('device-width', '1,5')
        expect(deviceOf(spy, 'mcb')).toMatchObject({mod: 8, w: 1.5})
        pick('device-row', '2')
        expect(deviceOf(spy, 'mcb')).toMatchObject({row: 1, mod: 8})
        pick('device-element', 'k3')
        pick('device-kind', 'rcbo')
        expect(deviceOf(spy, 'mcb')).toMatchObject({node: 'k3', kind: 'rcbo'})
        clickId('device-duplicate')
        expect(devices(spy).at(-1)).toMatchObject({kind: 'rcbo', row: 1, mod: 9.5})
        expect(devices(spy).at(-1).node).toBeUndefined()
        clickId('device-remove')
        expect(devices(spy)).toHaveLength(7)
        choose('mcb')
        pick('device-cabinet', 'c2')
        expect(deviceOf(spy, 'mcb', 1)).toMatchObject({row: 0, mod: 5})
        expect(getById('cabinet-c2').getAttribute('aria-pressed')).toBe('true')
    })
    it('says what every output switches', () => {
        const {spy} = edit(),
            output = (index) => deviceOf(spy, 'mod').outputs[index]
        choose('mod')
        pick('output-4-target', 'con')
        expect(output(3)).toEqual({id: 'od', code: 'D', device: 'con'})
        pick('output-4-target', 'm1')
        expect(output(3)).toEqual({id: 'od', code: 'D', node: 'm1'})
        pick('output-4-target', '')
        leave('output-4-name', 'zolder')
        leave('output-4-code', '4')
        fireEvent.click(getById('output-4-unsure'))
        expect(output(3)).toEqual({id: 'od', code: '4', name: 'zolder', unsure: true})
        pick('device-feed', 'k2')
        expect(deviceOf(spy, 'mod').feed).toBe('k2')
        pick('device-outputs', '2')
        expect(deviceOf(spy, 'mod').outputs).toHaveLength(2)
        leave('device-type', 'VMB8DC-20')
        expect(deviceOf(spy, 'mod').outputs).toHaveLength(8)
        fireEvent.click(getById('device-loose'))
        expect(deviceOf(spy, 'mod')).not.toHaveProperty('row')
    })
    it('makes a board from the list, changes it and takes it away', () => {
        const {spy, onStatus} = edit()
        clickId('cabinet-add')
        typeInto('cabinet-name', 'Kast tuinhuis')
        pick('cabinet-model', 'abb-for150-36')
        expect(getById('cabinet-fields').value).toBe('18')
        fireEvent.click(getById('cabinet-setup').querySelector('[data-sheet="e2"]'))
        clickId('cabinet-save')
        expect(spy.project.cabinets[2]).toMatchObject({name: 'Kast tuinhuis', model: 'abb-for150-36', rows: 2, fields: [18], sheets: ['e2'], devices: []})
        clickId('cabinet-settings')
        typeInto('cabinet-fields', 'veel')
        expect(getById('cabinet-save').disabled).toBe(true)
        typeInto('cabinet-fields', '12 + 6')
        clickId('cabinet-earlier')
        clickId('cabinet-save')
        expect(spy.project.cabinets[1]).toMatchObject({fields: [12, 6]})
        clickId('cabinet-settings')
        vi.spyOn(window, 'confirm').mockReturnValue(true)
        clickId('cabinet-remove')
        expect(spy.project.cabinets).toHaveLength(2)
        clickId('cabinet-settings')
        typeInto('cabinet-rows', '1')
        clickId('cabinet-save')
        expect(onStatus).toHaveBeenCalledWith(t('cabinets.fallsOff'))
    })
    it('begins with an empty project', () => {
        const {spy} = open({}, {...boardHouse(), cabinets: undefined})
        clickId('cabinet-first')
        typeInto('cabinet-name', 'Eerste')
        clickId('cabinet-save')
        expect(spy.project.cabinets).toMatchObject([{name: 'Eerste', rows: 3, fields: [12]}])
        fireEvent.click(getById('cabinet-add-device'))
        expect(byId('cabinet-unplaced')).toBeNull()
    })
})

describe('on paper', () => {
    it('draws every board on a sheet of its own, a wide one on A3', () => {
        const project = boardHouse()
        project.cabinets[0].fields = [12, 12, 12]
        const {container} = render(<CabinetSheets project={project} />)
        expect([...container.querySelectorAll('svg.sheet')].map((svg) => svg.getAttribute('viewBox'))).toEqual(['0 0 420 297', '0 0 297 210'])
        expect(container.textContent).toContain('eettafel (Eetkamer)')
        expect(container.textContent).toContain('terras ?')
        expect(render(<CabinetSheet project={project} cabinet={project.cabinets[1]} mode="phase" />).container.textContent).toContain('L1')
    })
    it('draws a device that is spare, gone or not certain', () => {
        const project = boardHouse()
        project.cabinets[0].devices.push({id: 'q', kind: 'other', row: 2, mod: 4, w: 1, node: 'weg', off: true}, {id: 'p', kind: 'psu', row: 2, mod: 6, w: 3, unsure: true}, {id: 'd8', kind: 'module', type: 'VMB8DC-20', name: 'Led', row: 2, mod: 10, w: 4, outputs: [{id: 'x', code: '1', device: 'p'}]})
        const world = cabinetWorld(project),
            {container} = render(<CabinetSheets project={project} only="c1" />)
        expect(container.textContent).toContain(t('cabinets.offShort'))
        const diagram = render(<DeviceDiagramPicture world={world} cabinet={project.cabinets[0]} device={project.cabinets[0].devices.at(-1)} />)
        expect(diagram.container.querySelector('svg').getAttribute('role')).toBe('img')
    })
    it('keeps a word whole when it fits, and shortens what does not', () => {
        expect(wrapped('Stopcontact slaapkamer 1', 11, 4)).toEqual(['Stopcontact', 'slaapkamer', '1'])
        expect(wrapped('Overspanningsbeveiliging', 10, 5)).toEqual(['Overspann-', 'ingsbevei-', 'liging'])
        expect(wrapped('een twee drie vier', 4, 2)).toEqual(['een', 'twe…'])
        expect(wrapped('', 4, 2)).toEqual([])
    })
})
