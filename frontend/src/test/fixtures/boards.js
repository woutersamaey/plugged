// SPDX-License-Identifier: AGPL-3.0-only
// A house with two boards on two sheets, for the tests of the page Kasten: a relay module that switches a lamp and, through a contactor, a socket.
import {baseProject, node} from '../utils.jsx'

export const boardHouse = () => ({
    ...baseProject(),
    name: 'Woning',
    een: [
        {
            id: 'e1',
            name: 'Kast garage',
            tree: [
                node('net', 'aansluiting', [
                    node('b1', 'bord', [
                        node('d1', 'diff', [node('k1', 'kring', [node('r1', 'relais', [node('l1', 'lichtpunt', [], {label: 'eettafel'})], {label: 'VR1 A'}), node('m1', 'rolluik', [node('mo', 'motor', [], {label: 'raam voor'})], {label: 'VS1'})], {label: '', p: {tekst: 'Relais', amp: 16, curve: 'C', polen: 2}})], {label: 'D1', p: {delta: 30, amp: 40, polen: 2, diffType: 'A'}}),
                        node('k2', 'kring', [node('r2', 'relais', [node('s1', 'stopcontact_pekid', [], {label: 'terras'})], {label: 'contactor'})], {label: 'B', p: {tekst: 'Buiten', amp: 20, curve: 'C', polen: 2}}),
                        node('k3', 'kring', [node('sub', 'subbord', [], {label: 'Kast berging'})], {label: '', p: {tekst: 'Naar berging', amp: 32, curve: 'C', polen: 4}}),
                    ]),
                ], {label: 'Net', p: {bescherming: 'differentieel', amp: 40, delta: 300, polen: 4}}),
            ],
        },
        {
            id: 'e2',
            name: 'Kast berging',
            tree: [node('van', 'aansluiting', [node('b2', 'bord', [node('k4', 'kring', [node('ov', 'oven', [], {label: 'oven'})], {label: 'O', p: {tekst: 'Oven', amp: 20, curve: 'C', polen: 2}}), node('k5', 'kring', [], {label: '', p: {tekst: 'Zonder label', amp: 16, polen: 2}})])], {label: 'Van garage', p: {bescherming: 'automatisch', amp: 32, polen: 4, voeding: 'sub'}})],
        },
    ],
    sit: [{id: 's1', name: 'Gelijkvloers', walls: [{id: 'w1', x1: 20, y1: 20, x2: 100, y2: 20}, {id: 'w2', x1: 100, y1: 20, x2: 100, y2: 80}, {id: 'w3', x1: 100, y1: 80, x2: 20, y2: 80}, {id: 'w4', x1: 20, y1: 80, x2: 20, y2: 20}], items: [{id: 'i1', kind: 'sym', node: 'l1', x: 60, y: 50, r: 0, s: 7}, {id: 't1', kind: 'text', txt: 'Eetkamer', x: 60, y: 40, s: 4, area: true}]}],
    checks: {k2: {status: 'tested', date: '2026-12-28', off: ['s1']}},
    cabinets: [
        {
            id: 'c1',
            name: 'Kast garage',
            place: 'Garage',
            model: 'abb-ca24r',
            rows: 3,
            fields: [12, 12],
            sheets: ['e1'],
            devices: [
                {id: 'main', kind: 'rcd', row: 0, mod: 0, w: 4, node: 'net'},
                {id: 'rcd', kind: 'rcd', row: 0, mod: 4, w: 2, node: 'd1', phase: 'L2'},
                {id: 'mcb', kind: 'mcb', row: 0, mod: 6, w: 2, node: 'k1'},
                {id: 'out', kind: 'mcb', row: 0, mod: 12, w: 2, node: 'k2'},
                {id: 'mod', kind: 'module', type: 'VMB4RYLD', row: 1, mod: 0, w: 4, name: 'VR1', outputs: [{id: 'oa', code: 'A', node: 'r1'}, {id: 'ob', code: 'B', device: 'con', unsure: true}, {id: 'oc', code: 'C', name: 'reserve zolder'}, {id: 'od', code: 'D'}]},
                {id: 'con', kind: 'contactor', type: 'iCT', spec: '25A', row: 2, mod: 0, w: 1, node: 'r2'},
                {id: 'lost', kind: 'module', type: 'VMB2BLE', loose: true, w: 4, name: 'Los', outputs: [{id: 'v1', code: 'VS1', node: 'm1'}, {id: 'v2', code: 'VS2'}], note: 'ligt onderaan'},
            ],
        },
        {id: 'c2', name: 'Kast berging', rows: 1, fields: [24], sheets: ['e2'], devices: [{id: 'm2', kind: 'main', row: 0, mod: 0, w: 4, node: 'van'}, {id: 'ovn', kind: 'mcb', row: 0, mod: 4, w: 1, node: 'k4'}]},
    ],
})
