// SPDX-License-Identifier: AGPL-3.0-only
import {controlsOf, otherCandidates, typeOfNew, usualSocket, withLoosePoint, withMovedPoint, withNewPoint, withoutPoint, withSplitPoint, withUnplugged} from '../../model/testRound.js'
import {circuitRows} from '../../model/circuitRows.js'
import {verify} from '../../model/rules.js'
import {findNode, flatten, updateNode} from '../../model/tree.js'
import {baseProject, node} from '../utils.jsx'

const project = () => ({
    ...baseProject(),
    een: [
        {id: 'e1', name: 'Kast', tree: [node('b', 'bord', [node('k1', 'kring', [node('s1', 'stopcontact_pekid')], {label: ''}), node('k2', 'kring', [node('s2', 'stopcontact_pekid', [node('o', 'oven')], {p: {nr: '7', h: true}}), node('r', 'relais', [node('l', 'lichtpunt')])], {label: '', p: {tekst: 'Oven'}})])]},
    ],
    sit: [{id: 'p', name: 'Gelijkvloers', walls: [], items: [{id: 'i1', kind: 'sym', type: 'stopcontact', h: true, mark: '?', x: 10, y: 10, s: 7, r: 90}, {id: 'i2', kind: 'sym', type: 'tafel', x: 1, y: 1}, {id: 'i3', kind: 'sym', node: 's2', x: 5, y: 5}]}],
})
const circuit = (doc, id) => findNode(doc.een[0].tree, id)

test('something not drawn yet: a new point with its name, of the kind this house uses', () => {
    const {project: next, id} = withNewPoint(project(), 'k1', typeOfNew(project(), 'socket'), ' achter de kast ')
    expect(circuit(next, 'k1').children.at(-1)).toMatchObject({id, type: 'stopcontact_pekid', label: 'achter de kast'})
    expect(usualSocket(baseProject())).toBe('stopcontact_pekid')
    expect(typeOfNew(project(), 'light')).toBe('lichtpunt')
    expect(typeOfNew(project(), 'oven')).toBe('oven')
})
test('a lamp hangs behind what switches it; not known yet: a switch with a question mark, so the schema stays right', () => {
    const doc = project(),
        unknown = withNewPoint(doc, 'k1', 'lichtpunt', 'trap')
    expect(circuit(unknown.project, 'k1').children.at(-1)).toMatchObject({type: 'schakelaar', label: '?', children: [{id: unknown.id, type: 'lichtpunt', label: 'trap'}]})
    expect(verify(unknown.project).filter((issue) => issue.rule === 'hierarchy')).toHaveLength(verify(doc).filter((issue) => issue.rule === 'hierarchy').length)
    expect(controlsOf(doc, circuit(doc, 'k2'))).toEqual([{id: 'r', name: 'r'}])
    const known = withNewPoint(doc, 'k2', 'lichtpunt', '', 'r')
    expect(circuit(known.project, 'r').children.map((child) => child.id)).toEqual(['l', known.id])
    // a spot may hang under a circuit itself
    expect(circuit(withNewPoint(doc, 'k1', 'spot').project, 'k1').children.at(-1).type).toBe('spot')
})
test('a loose symbol of the plan gets its circuit and stays where it is', () => {
    const {project: next, id} = withLoosePoint(project(), 'k1', 'i1')
    expect(circuit(next, id)).toMatchObject({type: 'stopcontact', p: {h: true}})
    expect(next.sit[0].items[0]).toEqual({id: 'i1', kind: 'sym', node: id, x: 10, y: 10, s: 7, r: 90})
})
test('a point of another circuit moves with what is behind it; a lamp takes its own relay along', () => {
    const doc = project()
    const next = withMovedPoint(doc, 'k1', 's2')
    expect(circuit(next, 'k1').children.map((child) => child.id)).toEqual(['s1', 's2'])
    expect(circuit(next, 's2').children.map((child) => child.id)).toEqual(['o'])
    // its number was that of the other circuit
    expect(circuit(next, 's2').p).toEqual({h: true})
    expect(circuit(next, 'k2').children.map((child) => child.id)).toEqual(['r'])
    expect(flatten(next.een[0].tree)).toHaveLength(flatten(doc.een[0].tree).length)
    const lamp = withMovedPoint(doc, 'k1', 'l')
    expect(circuit(lamp, 'k1').children.map((child) => [child.id, child.children.map((one) => one.id)])).toEqual([['s1', []], ['r', ['l']]])
    expect(circuit(lamp, 'k2').children.map((child) => child.id)).toEqual(['s2'])
    // already there: nothing changes
    expect(withMovedPoint(doc, 'k2', 'l')).toBe(doc)
    expect(circuit(withoutPoint(doc, 's1'), 'k1').children).toEqual([])
})
test('what else may have gone off: loose symbols first, then other circuits; no furniture', () => {
    const doc = project()
    expect(otherCandidates(doc, circuitRows(doc), 'k1').map((entry) => [entry.kind, entry.id, entry.circuit])).toEqual([
        ['loose', 'i1', ''],
        ['point', 's2', 'Oven'],
        ['point', 'l', 'Oven'],
    ])
})
test('a lamp behind a relay that also serves another one goes alone, behind a switch that is still to look up', () => {
    const doc = withNewPoint(project(), 'k2', 'lichtpunt', 'tweede', 'r').project,
        hierarchy = (one) => verify(one).filter((issue) => issue.rule === 'hierarchy').length,
        next = withMovedPoint(doc, 'k1', 'l')
    expect(circuit(next, 'k1').children.at(-1)).toMatchObject({type: 'schakelaar', label: '?', children: [{id: 'l', type: 'lichtpunt'}]})
    expect(circuit(next, 'r').children.map((child) => child.label)).toEqual(['tweede'])
    expect(hierarchy(next)).toBe(hierarchy(doc))
})
test('two of the three in one frame went off: the third is a point of its own, beside it on the plan', () => {
    const start = project(),
        doc = {...start, een: start.een.map((page) => ({...page, tree: updateNode(page.tree, 's2', (one) => ({...one, p: {...one.p, aantal: 3}}))}))},
        {project: next, id} = withSplitPoint(doc, 's2', 2)
    expect(circuit(next, 's2').p).toEqual({nr: '7', h: true, aantal: 2})
    expect(circuit(next, id)).toMatchObject({type: 'stopcontact_pekid', p: {h: true}, children: []})
    expect(circuit(next, 'k2').children.map((child) => child.id)).toEqual(['s2', id, 'r'])
    expect(next.sit[0].items.filter((item) => item.node === id)).toHaveLength(1)
    expect(withSplitPoint(doc, 's2', 3)).toBeNull()
    expect(withSplitPoint(doc, 'l', 1)).toBeNull()
})
test('what is plugged into a socket but still works becomes a point of its own', () => {
    const next = withUnplugged(project(), 'k2', 'o')
    expect(circuit(next, 's2').children).toEqual([])
    expect(circuitRows(next).find((row) => row.id === 'k2').points.map((point) => point.id)).toEqual(['s2', 'l', 'o'])
})
