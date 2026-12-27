// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
// Differentials of 30 mA that group circuits: spreading new circuits, and moving a circuit in or out of a group.
import {asksOwnDifferential, asksSensitive, differentialInfo, differentialProperties, moveBehind, placeOfCircuit, withCircuits} from '../../model/differentials.js'
import {generateOneWire, planOneWire} from '../../model/generateOneWire.js'
import {verify} from '../../model/rules.js'
import {findNode, flatten} from '../../model/tree.js'
import {typeOf} from '../../symbols/symbolLibrary.js'
import {baseProject, node} from '../utils.jsx'

const types = (...keys) => keys.map((key) => typeOf(baseProject(), key))
const entry = (id, extra = {}) => ({circuit: node(id, 'kring', []), sensitive: true, alone: false, ...extra})
const group = (id, circuits, p = {delta: 30, amp: 40, polen: 2}) => node(id, 'diff', circuits.map((circuit) => node(circuit, 'kring', [])), {p})
const layout = (children) => children.map((child) => (child.type === 'diff' ? child.children.map((circuit) => circuit.id) : child.id))
const letters = (count, from = 0) => Array.from({length: count}, (_, index) => 'C' + (index + from))

test('which circuits ask for 30 mA, and which for a differential of their own', () => {
    expect([types('stopcontact_pekid'), types('schakelaar', 'lichtpunt'), types('vaatwas'), types('laadpaal'), types('kookplaat'), types('oven', 'boiler')].map(asksSensitive)).toEqual([true, true, true, true, false, false])
    expect([types('laadpaal'), types('stopcontact_pekid')].map(asksOwnDifferential)).toEqual([true, false])
})
test('at most eight circuits behind one differential, evenly over new ones; the rest straight on the board, in their order', () => {
    expect(layout(withCircuits([], [entry('A'), entry('B', {sensitive: false}), entry('C')]))).toEqual([['A', 'C'], 'B'])
    expect(layout(withCircuits([], letters(8).map((id) => entry(id))))).toEqual([letters(8)])
    expect(layout(withCircuits([], letters(17).map((id) => entry(id)))).map((circuits) => circuits.length)).toEqual([6, 6, 5])
    expect(layout(withCircuits([], [entry('A'), entry('L', {alone: true}), entry('B')]))).toEqual([['A', 'B'], ['L']])
})
test('a differential of 30 mA that is there is filled first; one of 300 mA, or the one of a car charger, is not', () => {
    expect(layout(withCircuits([group('d1', letters(6)), node('K', 'kring', [])], [entry('X'), entry('Y'), entry('Z')]))).toEqual([[...letters(6), 'X', 'Y'], 'K', ['Z']])
    expect(layout(withCircuits([group('d1', ['A'], {delta: 300})], [entry('X')]))).toEqual([['A'], ['X']])
    const charger = group('d1', ['A'])
    charger.children[0].children = [node('ev', 'laadpaal')]
    expect(layout(withCircuits([charger], [entry('X')]))).toEqual([['A'], ['X']])
})
test('the specs of a differential: its properties, else its text', () => {
    expect(differentialInfo({polen: 2, amp: 40, delta: 30, diffType: 'A'})).toBe('2P 40A 30mA type A')
    expect(differentialInfo({polen: 2, amp: 40, curve: 'C', delta: 30})).toBe('2P C40 30mA')
    expect(differentialProperties({info: '4P 40A 30mA type A'})).toEqual({polen: 4, amp: 40, delta: 30, diffType: 'A'})
    expect(differentialProperties({info: '4P 40A 30mA', p: {delta: 100}})).toEqual({polen: 4, amp: 40, delta: 100})
})
test('a circuit goes behind a new differential, another one, or straight on the board; the others stay where they are', () => {
    const tree = [node('b', 'bord', [node('A', 'kring', [node('s', 'stopcontact')]), group('d1', ['B', 'C']), node('D', 'kring', [node('x', 'subbord', [node('E', 'kring', [])])])])]
    const board = (changed) => layout(changed[0].children)
    expect(placeOfCircuit(tree, 'A')).toMatchObject({boardId: 'b', current: null, groups: [{id: 'd1'}]})
    expect(placeOfCircuit(tree, 'B')).toMatchObject({boardId: 'b', current: 'd1'})
    expect(placeOfCircuit(tree, 'E')).toMatchObject({boardId: 'x', groups: []})
    expect(board(moveBehind(tree, 'A', 'd1'))).toEqual([['B', 'C', 'A'], 'D'])
    expect(findNode(moveBehind(tree, 'A', 'd1'), 's')).toBeTruthy()
    expect(board(moveBehind(tree, 'A', 'new'))).toEqual([['A'], ['B', 'C'], 'D'])
    expect(board(moveBehind(tree, 'B', null))).toEqual(['A', ['C'], 'B', 'D'])
    expect(board(moveBehind(tree, 'B', 'new'))).toEqual(['A', ['C'], ['B'], 'D'])
    expect(moveBehind(tree, 'B', 'd1')).toBe(tree)
    expect(flatten(moveBehind(tree, 'E', 'new')).map((element) => element.id)).toHaveLength(flatten(tree).length + 1)
})

let next = 0
const sym = (type, mark) => ({id: 'i' + ++next, kind: 'sym', type, x: 10 * next, y: 20, r: 0, s: 7, mark})
const withPlan = (items, een) => ({...baseProject(), ...(een ? {een} : {}), sit: [{id: 's1', name: 'Plan', walls: [], items}]})
const fromPlan = [sym('stopcontact_pekid', 'A1'), sym('schakelaar', 'B1'), sym('lichtpunt', 'B1'), sym('vaatwas', 'C1'), sym('kookplaat', 'D1'), sym('laadpaal', 'E1')]

test('Eendraadschema maken gives a schema without errors about the differentials', () => {
    const {project} = generateOneWire(withPlan(fromPlan), typeOf)
    expect(layout(project.een[0].tree[0].children[0].children.map((child) => ({...child, id: child.label, children: child.children.map((circuit) => ({...circuit, id: circuit.label}))})))).toEqual([['A', 'B', 'C'], 'D', ['E']])
    const about = ['kring.sensitive', 'kring.noDiff', 'ev.differential', 'diff.circuits', 'main.diff']
    expect(verify(project).filter((issue) => about.includes(issue.rule))).toEqual([])
})
test('the choice in the dialog counts; a board behind 30 mA gets no groups; the circuits can go under another board', () => {
    const {project} = generateOneWire(withPlan(fromPlan), typeOf, {A: {sensitive: false}, D: {sensitive: true}})
    expect(project.een[0].tree[0].children[0].children.map((child) => child.label || child.children.map((circuit) => circuit.label).join(''))).toEqual(['A', 'BCD', 'E'])
    const een = [
        {id: 'e1', name: '1', tree: [node('v1', 'aansluiting', [node('b1', 'bord', [node('F', 'kring', [node('s2', 'subbord')], {label: 'F'})])], {p: {bescherming: 'differentieel', delta: 300}})]},
        {id: 'e2', name: '2', tree: [node('v2', 'aansluiting', [node('b2', 'bord', [])], {p: {bescherming: 'differentieel', delta: 30, voeding: 's2'}})]},
    ]
    const other = generateOneWire(withPlan([sym('stopcontact_pekid', 'A1')], een), typeOf, {}, {boardId: 'b2'}).project
    expect(other.een[1].tree[0].children[0].children.map((child) => child.type)).toEqual(['kring'])
    expect(other.een[0].tree[0].children[0].children).toHaveLength(1)
    expect(planOneWire(withPlan(fromPlan), typeOf).circuits.map((circuit) => [circuit.letter, circuit.sensitive, circuit.alone])).toEqual([['A', true, false], ['B', true, false], ['C', true, false], ['D', false, false], ['E', true, true]])
})
