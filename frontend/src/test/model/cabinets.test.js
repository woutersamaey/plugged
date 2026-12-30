// SPDX-License-Identifier: AGPL-3.0-only
// The boards as they hang on the wall: places on the rails, and what the devices are for according to the eendraadschema.
import {CABINET_MODELS, cabinetsOf, changedCabinet, changedDevice, changedOutput, countedPlace, coverBetween, deviceFor, droppedDevice, fieldsOf, firstPlace, fits, freeModules, gapsOf, MODULE_TYPES, modulesOf, nearestPlace, newCabinet, newDevice, outputsOf, partsOf, placedDevice, placesOf, withCabinetAdded, withCabinetMoved, withDeviceToCabinet, withoutCabinet, withoutDevices} from '../../model/cabinets.js'
import {branchesOf, cabinetWorld, colourIn, describeLoads, deviceView, elementName, findInCabinets, groupSpans, legendOf, linkChoices, pathTo, relatedTo, unplacedOf} from '../../model/cabinetView.js'
import {circuitRows} from '../../model/circuitRows.js'
import {boardLabels} from '../../model/letters.js'
import {mergeProjects} from '../../model/merge.js'
import {removeNode} from '../../model/tree.js'
import {boardHouse} from '../fixtures/boards.js'

const garage = (project = boardHouse()) => cabinetsOf(project)[0]
const viewOf = (world, id) => deviceView(world, world.devices.get(id).cabinet, world.devices.get(id).device)

describe('the rails', () => {
    it('knows the boards that are for sale: rows and fields that are possible', () => {
        for (const model of Object.values(CABINET_MODELS)) expect(newCabinet({model: 'x', ...model})).toMatchObject({rows: model.rows, fields: model.fields})
        expect(modulesOf(newCabinet({model: 'abb-ca38rt'})) * 7).toBe(252)
        expect(newCabinet({model: 'ide-40as96po', name: 'Berging'})).toMatchObject({name: 'Berging', model: 'ide-40as96po', rows: 4, fields: [24], devices: []})
        // out of bounds is brought back in; an unknown model is no model
        expect(newCabinet({model: 'zelfbouw', rows: 40, fields: [1, 90]})).toMatchObject({rows: 12, fields: [2, 48]})
        expect(newCabinet({model: 'zelfbouw'}).model).toBeUndefined()
    })
    it('finds free places, in half modules', () => {
        const cabinet = garage()
        expect(fits(cabinet, 0, 8, 4)).toBe(true)
        expect(fits(cabinet, 0, 7, 4)).toBe(false)
        expect(fits(cabinet, 0, 22.5, 2)).toBe(false)
        expect(fits(cabinet, 3, 0, 1)).toBe(false)
        expect(gapsOf(cabinet, 0)).toEqual([{mod: 8, w: 4}, {mod: 14, w: 10}])
        expect(freeModules(cabinet)).toBe(14 + 20 + 23)
        expect(nearestPlace(cabinet, 0, 5.2, 4)).toBe(8)
        expect(nearestPlace(cabinet, 0, 0, 11)).toBeNull()
        expect(firstPlace(cabinet, 11)).toEqual({row: 1, mod: 12})
        expect(firstPlace(cabinet, 30)).toBeNull()
        expect(partsOf(cabinet)).toEqual([{from: 0, to: 12}, {from: 12, to: 24}])
        expect(partsOf(cabinetsOf(boardHouse())[1])).toHaveLength(2)
    })
    it('puts nothing over the plastic between two fields: no device and no busbar goes on from one into the other', () => {
        const cabinet = garage(),
            empty = {...cabinet, devices: []}
        expect(fieldsOf(cabinet)).toEqual([{from: 0, to: 12}, {from: 12, to: 24}])
        expect(fits(empty, 0, 8, 4)).toBe(true)
        expect(fits(empty, 0, 10, 4)).toBe(false)
        expect(fits(empty, 0, 12, 4)).toBe(true)
        expect(nearestPlace(empty, 0, 10, 4)).toBe(8)
        expect(nearestPlace(empty, 0, 10.9, 4)).toBe(12)
        expect(firstPlace(empty, 13)).toBeNull()
        expect(gapsOf(empty, 0)).toEqual([{mod: 0, w: 12}, {mod: 12, w: 12}])
        // ABB: a field of 250 mm with an opening of twelve modules; an unknown board: about two modules of plastic
        expect(coverBetween(cabinet)).toBe(2.3)
        expect(coverBetween({fields: [12, 12]})).toBe(2)
        // what was put across it before stays, and can be renamed, but not moved to another such place
        const old = {...cabinet, devices: [{id: 'x', kind: 'psu', row: 0, mod: 11, w: 3}]}
        expect(changedDevice(old, 'x', {name: 'oud'}).devices[0]).toMatchObject({mod: 11, name: 'oud'})
        expect(changedDevice(old, 'x', {mod: 10})).toBeNull()
        expect(changedCabinet(old, {name: 'G'})).toMatchObject({name: 'G'})
        expect(changedCabinet(old, {rows: 4})).toBeNull()
        const world = cabinetWorld({...boardHouse(), cabinets: [{...cabinet, devices: [{id: 'd', kind: 'rcd', row: 1, mod: 0, w: 2, node: 'd1'}, {id: 'a', kind: 'mcb', row: 0, mod: 10, w: 2, node: 'k1'}, {id: 'b', kind: 'mcb', row: 0, mod: 12, w: 2, node: 'k1'}]}]})
        expect(groupSpans(world, world.project.cabinets[0], 0).map(({from, to}) => [from, to])).toEqual([[10, 12], [12, 14]])
    })
    it('puts a device on a rail, moves it and refuses what does not fit', () => {
        const cabinet = garage(),
            psu = newDevice('psu', {w: 4.5})
        expect(placedDevice(cabinet, psu, {row: 0, mod: 9}).devices.at(-1)).toMatchObject({row: 0, mod: 14, w: 4.5})
        expect(placedDevice(cabinet, psu, {row: 0, mod: 9}, true)).toBeNull()
        expect(placedDevice(cabinet, newDevice('other', {w: 40}))).toBeNull()
        expect(placedDevice(cabinet, newDevice('module', {type: 'VMB4DC', loose: true})).devices.at(-1)).not.toHaveProperty('row')
        expect(droppedDevice(cabinet, 'mcb', 1, 2).devices.find(({id}) => id === 'mcb')).toMatchObject({row: 1, mod: 4})
        expect(droppedDevice(cabinet, 'weg', 1, 2)).toBeNull()
        expect(changedDevice(cabinet, 'mcb', {mod: 5})).toBeNull()
        expect(changedDevice(cabinet, 'weg', {})).toBeNull()
        const loose = changedDevice(cabinet, 'mcb', {loose: true}).devices.find(({id}) => id === 'mcb')
        expect(loose).toMatchObject({loose: true})
        expect(loose).not.toHaveProperty('mod')
        expect(countedPlace(loose)).toEqual({})
        // back on a rail: the first free place
        expect(changedDevice(cabinet, 'lost', {loose: false}).devices.find(({id}) => id === 'lost')).toMatchObject({row: 0, mod: 8})
        // what is emptied is not kept
        expect(changedDevice(cabinet, 'mod', {name: ''}).devices.find(({id}) => id === 'mod')).not.toHaveProperty('name')
    })
    it('does not let a device fall off when a board gets smaller', () => {
        expect(changedCabinet(garage(), {rows: 2})).toBeNull()
        expect(changedCabinet(garage(), {fields: [12]})).toBeNull()
        expect(changedCabinet(garage(), {fields: [14], name: 'G', note: ''})).toMatchObject({fields: [14], name: 'G', sheets: ['e1']})
    })
    it('brings a device to another board, with what points at it', () => {
        const project = boardHouse(),
            moved = withDeviceToCabinet(project, 'con', 'c2')
        expect(placesOf(moved).get('r2')).toMatchObject({cabinet: {id: 'c2'}, device: {id: 'con', row: 0, mod: 5}})
        expect(garage(moved).devices.find(({id}) => id === 'mod').outputs[1].device).toBe('con')
        expect(withDeviceToCabinet(project, 'con', 'weg')).toBeNull()
        expect(withDeviceToCabinet(project, 'mod', 'c2', {row: 0, mod: 1}, true)).toBeNull()
    })
    it('forgets a contactor that is gone, and keeps the other outputs', () => {
        const project = withoutDevices(boardHouse(), ['con']),
            {outputs} = garage(project).devices.find(({id}) => id === 'mod')
        expect(outputs[1]).toEqual({id: 'ob', code: 'B', unsure: true})
        expect(outputs[0].node).toBe('r1')
        expect(cabinetsOf(withoutCabinet(boardHouse(), 'c1')).map(({id}) => id)).toEqual(['c2'])
        expect(cabinetsOf(withCabinetMoved(boardHouse(), 'c1', 1)).map(({id}) => id)).toEqual(['c2', 'c1'])
        expect(cabinetsOf(withCabinetAdded({}, newCabinet({name: 'x'})))).toHaveLength(1)
    })
    it('makes the outputs of a module, and one switches an element or a contactor', () => {
        const module = newDevice('module', {type: 'VMB8DC-20'})
        expect(module).toMatchObject({w: MODULE_TYPES['VMB8DC-20'].w})
        expect(module.outputs.map(({code}) => code).join('')).toBe('ABCDEFGH')
        expect(outputsOf(10).at(-1).code).toBe('10')
        const [first] = module.outputs,
            linked = changedOutput(module, first.id, {node: 'r1', unsure: true}),
            switched = changedOutput(linked, first.id, {device: 'con'})
        expect(linked.outputs[0]).toEqual({id: first.id, code: 'A', node: 'r1', unsure: true})
        expect(switched.outputs[0]).toEqual({id: first.id, code: 'A', device: 'con', unsure: true})
        expect(changedOutput(switched, first.id, {device: undefined, unsure: false}).outputs[0]).toEqual({id: first.id, code: 'A'})
    })
    it('knows what a circuit or a differential is on the rail', () => {
        const world = cabinetWorld(boardHouse()),
            kindOf = (id) => deviceFor(world.nodes.get(id).node)
        expect(kindOf('k3')).toMatchObject({kind: 'mcb', w: 4, node: 'k3'})
        expect(kindOf('d1')).toMatchObject({kind: 'rcd', w: 2})
        expect(kindOf('net')).toMatchObject({kind: 'rcd', w: 4})
        expect(kindOf('van')).toMatchObject({kind: 'main', w: 4})
        expect(kindOf('r1').kind).toBe('contactor')
        expect(kindOf('l1').kind).toBe('other')
    })
})

describe('what the devices are for', () => {
    it('takes the name, rating and status of the circuit itself', () => {
        const world = cabinetWorld(boardHouse())
        expect(viewOf(world, 'out')).toMatchObject({name: 'B · Buiten', letter: 'B', spec: 'C20', colour: 'socket', status: 'tested', symbol: 'stopcontact_pekid'})
        expect(viewOf(world, 'mcb')).toMatchObject({name: 'Relais', colour: 'light', group: 'd1', phase: 'L2'})
        expect(viewOf(world, 'rcd')).toMatchObject({name: 'D1', spec: '40A 30mA A', colour: 'protection'})
        expect(viewOf(world, 'main')).toMatchObject({name: 'Net', spec: '40A 300mA', status: null})
        expect(viewOf(world, 'ovn')).toMatchObject({colour: 'appliance', symbol: 'oven', group: null})
    })
    it('tells what every output switches, also through a contactor', () => {
        const world = cabinetWorld(boardHouse()),
            {outputs, colour, circuits} = viewOf(world, 'mod')
        expect(outputs.map(({name, colour: one, free, unsure}) => [name, one, free, unsure])).toEqual([
            ['eettafel', 'light', false, false],
            ['terras', 'socket', false, true],
            ['reserve zolder', 'spare', false, false],
            ['', 'spare', true, false],
        ])
        expect(outputs[0].loads).toMatchObject([{id: 'l1', room: 'Eetkamer', count: 1}])
        expect(outputs[1].via.device.id).toBe('con')
        expect(colour).toBe('light')
        // the contactor gets its power from its own circuit, not from that of the module
        expect(circuits).toEqual(['k1'])
        expect(viewOf(world, 'con').drivers).toMatchObject([{device: {id: 'mod'}, output: {code: 'B'}}])
        expect(viewOf(world, 'lost').outputs[0]).toMatchObject({name: 'raam voor', colour: 'blind'})
        expect(describeLoads(outputs[0].loads)).toBe('eettafel (Eetkamer)')
    })
    it('follows the current from the main switch, across the boards', () => {
        const world = cabinetWorld(boardHouse())
        expect(pathTo(world, 'k4').map(({id, place}) => [id, place?.device.id])).toEqual([['net', 'main'], ['k3', undefined], ['van', 'm2'], ['k4', 'ovn']])
        expect(pathTo(world, 'l1').map(({id}) => id)).toEqual(['net', 'd1', 'k1', 'r1', 'l1'])
        expect(pathTo(world, 'weg')).toEqual([])
        expect([...relatedTo(world, 'mod', 'ob')].sort()).toEqual(['con', 'main', 'mod', 'mod:ob', 'out'])
        expect([...relatedTo(world, 'out')].sort()).toEqual(['con', 'main', 'mod', 'mod:ob', 'out'])
        expect([...relatedTo(world, 'weg')]).toEqual(['weg'])
        expect(relatedTo(world, 'main').has('ovn')).toBe(true)
    })
    it('draws what is behind a breaker, a differential and a module', () => {
        const world = cabinetWorld(boardHouse()),
            names = (id) => branchesOf(world, viewOf(world, id)).map(({code, name}) => [code, name])
        expect(names('mcb')).toEqual([['VR1 A', 'eettafel'], ['Los VS1', 'raam voor']])
        expect(names('main')).toEqual([['', 'D1'], ['', 'B · Buiten'], ['', 'Naar berging']])
        expect(names('rcd')).toEqual([['', 'Relais']])
        expect(names('mod').map(([code]) => code)).toEqual(['A', 'B', 'C', 'D'])
        expect(names('con')).toEqual([['', 'terras']])
    })
    it('finds a lamp, a room and a type, the output itself first', () => {
        const world = cabinetWorld(boardHouse()),
            found = (words) => findInCabinets(world, words).map(({device, output}) => [device.id, output])
        expect(found('eettafel')).toEqual([['mod', 'oa'], ['mcb', null]])
        expect(found('EETKAMER licht')[0]).toEqual(['mod', 'oa'])
        expect(found('terras')).toContainEqual(['con', null])
        expect(found('onderaan')).toEqual([['lost', null]])
        expect(found('  ')).toEqual([])
        expect(found('zwembad')).toEqual([])
    })
    it('colours by kind, differential, test and phase', () => {
        const world = cabinetWorld(boardHouse()),
            cabinet = garage(),
            view = viewOf(world, 'mod')
        expect(new Set(['kind', 'group', 'status', 'phase'].map((mode) => colourIn(world, viewOf(world, 'mcb'), mode))).size).toBe(4)
        expect(colourIn(world, view, 'kind', view.outputs[0])).toBe(colourIn(world, viewOf(world, 'mcb'), 'kind'))
        expect(colourIn(world, view, 'group', view.outputs[0])).toBe(colourIn(world, viewOf(world, 'rcd'), 'group'))
        expect(legendOf(world, cabinet, 'kind').map(({key}) => key)).toEqual(['socket', 'light', 'blind', 'protection', 'spare'])
        expect(legendOf(world, cabinet, 'group')).toMatchObject([{key: 'd1', label: 'D1 · 40A 30mA A'}])
        expect(legendOf(world, cabinet, 'status')).toHaveLength(3)
        expect(legendOf(world, cabinet, 'phase')).toHaveLength(3)
        expect(groupSpans(world, cabinet, 0)).toMatchObject([{group: 'd1', from: 6, to: 8}])
    })
    it('says what has no place yet, and what a device can be linked to', () => {
        const project = boardHouse(),
            world = cabinetWorld(project)
        expect(unplacedOf(world, garage(project)).map(({id}) => id)).toEqual(['k3'])
        expect(unplacedOf(world, project.cabinets[1])).toMatchObject([{id: 'k5', name: 'Zonder label', page: 'Kast berging'}])
        expect(linkChoices(world, ['relais'])).toEqual([{page: 'Kast garage', elements: [{id: 'r1', name: 'VR1 A · eettafel · Relais', placed: true}, {id: 'r2', name: 'contactor · terras · B · Buiten', placed: true}]}])
        expect(elementName(world, 'weg')).toBe('')
    })
    it('keeps a device whose circuit was taken away, and says so', () => {
        const project = boardHouse(),
            without = {...project, een: project.een.map((page) => ({...page, tree: removeNode(page.tree, 'k2')}))},
            world = cabinetWorld(without)
        expect(viewOf(world, 'out')).toMatchObject({gone: true, name: ''})
        expect(viewOf(world, 'mod').outputs[1]).toMatchObject({name: '', gone: false})
        expect(branchesOf(world, viewOf(world, 'out'))).toEqual([])
    })
})

describe('with the rest of the project', () => {
    it('tells the circuits where their breaker is', () => {
        const rows = circuitRows(boardHouse()),
            row = rows.find(({id}) => id === 'k2')
        expect(row).toMatchObject({rail: 1, slot: 13, inBoard: {cabinet: {id: 'c1'}, device: {id: 'out'}}})
        expect(rows.find(({id}) => id === 'k3')).toMatchObject({rail: 0, slot: 0, inBoard: null})
        expect(boardLabels(boardHouse())[0].labels.find(({nodeId}) => nodeId === 'k2')).toMatchObject({rij: 1, positie: 13})
    })
    it('puts the work of two people on one board together', () => {
        const base = boardHouse(),
            mine = {...base, cabinets: [droppedDevice(base.cabinets[0], 'mcb', 2, 4), base.cabinets[1]]},
            theirs = {...base, cabinets: [changedDevice(base.cabinets[0], 'mod', {note: 'getest'}), base.cabinets[1]]},
            {project, conflicts} = mergeProjects(base, mine, theirs)
        expect(conflicts).toEqual([])
        expect(garage(project).devices.find(({id}) => id === 'mcb').row).toBe(2)
        expect(garage(project).devices.find(({id}) => id === 'mod').note).toBe('getest')
    })
})
