// SPDX-License-Identifier: AGPL-3.0-only
// What a plan looks like (the building in grey, the kinds in their colours) and what the bar above it shows of it.
import {act, fireEvent, render} from '@testing-library/react'
import SituationSchema from '../../../features/situation/SituationSchema.jsx'
import {FOCUS_COLOUR, SituationSheet} from '../../../features/situation/SituationSheet.jsx'
import {inPdfFont} from '../../../features/project/pdfFonts.js'
import {KIND_COLOURS} from '../../../model/planKinds.js'
import {baseProject, byId, clickId, getById, mount, node} from '../../utils.jsx'

const sym = (id, x, y, extra) => ({id, kind: 'sym', x, y, r: 0, s: 7, ...extra})
const project = () => ({
    ...baseProject(),
    een: [
        {
            id: 'e1',
            name: 'Kast',
            tree: [
                node('a', 'aansluiting', [
                    node('b', 'bord', [
                        node('k1', 'kring', [node('s1', 'stopcontact'), node('s2', 'stopcontact')], {label: 'B', p: {tekst: 'Keuken'}}),
                        node('k2', 'kring', [node('sw', 'schakelaar', [node('l1', 'lichtpunt')])], {label: '', p: {tekst: 'Buiten'}}),
                    ]),
                ]),
            ],
        },
    ],
    sit: [
        {
            id: 'p1',
            name: 'Gelijkvloers',
            dims: false,
            walls: [{id: 'w1', x1: 20, y1: 20, x2: 120, y2: 20}],
            items: [sym('i1', 40, 60, {node: 's1'}), sym('i2', 80, 60, {node: 'l1'}), sym('i3', 120, 60, {type: 'wc'}), {id: 't1', kind: 'text', txt: 'Hal', x: 60, y: 100, s: 4, r: 0}],
        },
        {id: 'p2', name: 'Verdieping', walls: [], items: [sym('i4', 40, 60, {node: 's2'})]},
    ],
})
const lineColour = (container, id) => container.querySelector(`#sit-item-${id} g[stroke]`).getAttribute('stroke')
const sheet = (container) => container.querySelector('svg.sheet')

test('the building is grey, each kind has its colour, and without colours the installation is black', () => {
    const p = project(),
        draw = (doc) => render(<SituationSheet project={doc} page={doc.sit[0]} number={1} total={2} />).container,
        symbolColours = (container) => [...container.querySelectorAll('[data-kind]')].map((group) => [group.dataset.kind, group.querySelector('g[stroke]').getAttribute('stroke')])
    expect(symbolColours(draw(p))).toEqual([
        ['socket', KIND_COLOURS.socket],
        ['light', KIND_COLOURS.light],
        ['furnishing', KIND_COLOURS.furnishing],
    ])
    expect(draw(p).querySelector('.plan-walls line').getAttribute('stroke')).not.toBe('#000')
    expect(symbolColours(draw({...p, planStyle: {colours: false}})).map(([, colour]) => colour)).toEqual(['#000', '#000', KIND_COLOURS.furnishing])
})
test('a page of the bedradingsschema is drawn as before, in black', () => {
    const p = project(),
        page = {id: 'w', name: 'W', walls: p.sit[0].walls, items: p.sit[0].items, wires: [], boxes: []},
        {container} = render(<SituationSheet project={p} page={page} number={1} total={1} kinds={['light']} />)
    expect(container.querySelector('.plan-walls')).toBeNull()
    expect(container.querySelector('line[stroke-width="1.6"]').getAttribute('stroke')).toBe('#000')
    expect(container.querySelectorAll('[data-kind]')).toHaveLength(0)
})
test('the white edge of a marking becomes a text of its own under it for the PDF', () => {
    const p = project(),
        {container} = render(<SituationSheet project={p} page={p.sit[0]} number={1} total={2} />),
        marks = [...inPdfFont(sheet(container)).querySelectorAll('.symbol-mark')]
    expect(marks.map((mark) => [mark.textContent, mark.getAttribute('fill'), mark.getAttribute('stroke')])).toEqual([
        ['B1', '#fff', '#fff'],
        ['B1', KIND_COLOURS.socket, null],
    ])
    expect(marks.some((mark) => mark.hasAttribute('paint-order'))).toBe(false)
})

test('a kind switched on in the bar leaves out the others, on the screen only; a selected symbol stays', () => {
    const {container, spy} = mount(SituationSchema, project(), {pageIndex: 0}),
        before = spy.project
    expect(getById('sit-view-socket').querySelector('small')).toHaveTextContent('1')
    clickId('sit-view-light')
    expect(getById('sit-view-light')).toHaveAttribute('aria-pressed', 'true')
    expect([byId('sit-item-i1'), byId('sit-item-i2'), byId('sit-item-i3'), byId('sit-item-t1')].map(Boolean)).toEqual([false, true, true, true])
    expect(spy.project).toBe(before)
    // Ctrl+A takes what can be seen
    fireEvent.keyDown(document.body, {key: 'a', ctrlKey: true})
    expect(byId('sit-item-i1')).toBeNull()
    clickId('sit-view-all')
    expect(byId('sit-item-i1')).toBeTruthy()
    fireEvent.pointerDown(getById('sit-item-i1'), {clientX: 40, clientY: 60})
    fireEvent.pointerUp(sheet(container))
    clickId('sit-view-light')
    expect(byId('sit-item-i1')).toBeTruthy()
})
test('a selection box does not take symbols that are not shown', () => {
    const {container} = mount(SituationSchema, project(), {pageIndex: 0})
    clickId('sit-view-light')
    fireEvent.pointerDown(sheet(container), {clientX: 30, clientY: 45})
    fireEvent.pointerMove(sheet(container), {clientX: 95, clientY: 75})
    fireEvent.pointerUp(sheet(container))
    fireEvent.keyDown(document.body, {key: 'Delete'})
    clickId('sit-view-all')
    expect([byId('sit-item-i1'), byId('sit-item-i2')].map(Boolean)).toEqual([true, false])
})
test('while a component is placed everything shows', () => {
    mount(SituationSchema, project(), {pageIndex: 0})
    clickId('sit-view-light')
    expect(byId('sit-item-i1')).toBeNull()
    clickId('sit-tool-sym')
    expect(byId('sit-item-i1')).toBeTruthy()
    clickId('sit-tool-select')
    expect(byId('sit-item-i1')).toBeNull()
})
test('a circuit chosen by its name stands out, says where else it is, and the way back', () => {
    const onPageIndex = vi.fn(),
        {container} = mount(SituationSchema, project(), {pageIndex: 0, onPageIndex})
    expect([...getById('sit-view-circuit').options].map((option) => option.textContent)).toEqual(expect.arrayContaining(['B · Keuken (2)', 'Buiten (1)']))
    fireEvent.change(getById('sit-view-circuit'), {target: {value: 'k1'}})
    expect(lineColour(container, 'i1')).toBe(FOCUS_COLOUR)
    expect(lineColour(container, 'i2')).not.toBe(KIND_COLOURS.light)
    expect(container.querySelectorAll('.focus-spot')).toHaveLength(1)
    clickId('sit-view-page-1')
    expect(onPageIndex).toHaveBeenCalledWith(1)
    clickId('sit-view-all')
    expect(lineColour(container, 'i2')).toBe(KIND_COLOURS.light)
    expect(byId('sit-view-all')).toBeNull()
})
test('the circuit of the selected symbol is in its Eigenschappen, with a button to show it', () => {
    const {container} = mount(SituationSchema, project(), {pageIndex: 0})
    fireEvent.pointerDown(getById('sit-item-i2'), {clientX: 80, clientY: 60})
    fireEvent.pointerUp(sheet(container))
    clickId('sym-show-circuit')
    expect(getById('sit-view-circuit').value).toBe('k2')
    expect(lineColour(container, 'i2')).toBe(FOCUS_COLOUR)
    clickId('sym-show-circuit')
    expect(getById('sit-view-circuit').value).toBe('')
})
test('the colours are switched off for the whole project, and on again', () => {
    const {spy} = mount(SituationSchema, project(), {pageIndex: 0})
    clickId('sit-view-colours')
    expect(spy.project.planStyle).toEqual({colours: false})
    clickId('sit-view-colours')
    expect(spy.project.planStyle).toEqual({})
})
test('the paper the plans are printed on is part of the project; A4 is the default', () => {
    const {spy} = mount(SituationSchema, project(), {pageIndex: 0}),
        paper = getById('sit-view-paper')
    expect(paper.value).toBe('a4')
    fireEvent.change(paper, {target: {value: 'duplex'}})
    expect(spy.project.planStyle).toEqual({paper: 'duplex'})
    fireEvent.change(paper, {target: {value: 'a4'}})
    expect(spy.project.planStyle).toBeUndefined()
})
test('an empty project and the bedradingsschema have no such bar', () => {
    mount(SituationSchema, baseProject(), {pageIndex: 0})
    expect(byId('sit-view')).toBeNull()
})

test('the grid only shows while something is drawn or moved, and for a moment after a step or another grid', () => {
    vi.useFakeTimers()
    try {
        const {container} = mount(SituationSchema, project(), {pageIndex: 0}),
            shown = () => getById('sit-gridlines').classList.contains('shown'),
            move = (x, y) => fireEvent.pointerMove(sheet(container), {clientX: x, clientY: y})
        move(60, 80)
        expect(shown()).toBe(false)
        // a wall: from the moment the pointer is on the sheet
        clickId('sit-tool-wall')
        expect(shown()).toBe(false)
        move(60, 80)
        expect(shown()).toBe(true)
        fireEvent.pointerLeave(sheet(container))
        clickId('sit-tool-select')
        expect(shown()).toBe(false)
        // a symbol: not on a click, but when it moves
        fireEvent.pointerDown(getById('sit-item-i1'), {clientX: 40, clientY: 60})
        expect(shown()).toBe(false)
        move(50, 60)
        expect(shown()).toBe(true)
        fireEvent.pointerUp(sheet(container))
        expect(shown()).toBe(false)
        fireEvent.keyDown(document.body, {key: 'ArrowRight'})
        expect(shown()).toBe(true)
        act(() => vi.advanceTimersByTime(2000))
        expect(shown()).toBe(false)
        fireEvent.change(getById('sit-grid'), {target: {value: '10'}})
        expect(shown()).toBe(true)
    } finally {
        vi.useRealTimers()
    }
})
