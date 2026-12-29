// SPDX-License-Identifier: AGPL-3.0-only
// An AI assistant with a key, as the tests of the tools use it.
import {start} from './helpers.js'

export const VERSION = '2026-07-28'
const node = (id, type, children = [], extra = {}) => ({id, type, label: '', info: '', ...extra, children})
/** A small house: a board with two circuits and one floor with a loose socket. */
export const HOUSE = {
    name: 'Woning',
    een: [
        {
            id: 'e1',
            name: 'Kast berging',
            tree: [
                node('a', 'aansluiting', [
                    node('b', 'bord', [
                        node('k1', 'kring', [node('s1', 'stopcontact_pekid', [], {label: 'spoelbak'}), node('s2', 'stopcontact_pekid', [], {label: 'eiland'})], {p: {tekst: 'Keuken', amp: 20, curve: 'C', polen: 2}}),
                        node('k2', 'kring', [node('o', 'oven', [], {label: 'oven'}), node('r', 'relais', [node('l', 'lichtpunt', [], {label: 'lamp'})], {label: 'VR1'})], {p: {tekst: 'Oven', amp: 20, curve: 'C', polen: 2}}),
                    ]),
                ]),
            ],
        },
    ],
    sit: [{id: 'p1', name: 'Gelijkvloers', walls: [], items: [{id: 'x1', kind: 'sym', type: 'stopcontact_pekid', x: 50, y: 50, r: 0, s: 7}]}],
    wire: [],
    footer: {},
}
/** An assistant of the administrator on that house: `call(tool, args)` answers what the tool says, `value` only its data. */
export const assistant = async () => {
    const world = start()
    const user = await world.signedIn(),
        {key} = (await user.post('/api/ai/keys', {name: 'proef', days: 30})).body,
        {id} = (await user.post('/api/projects', HOUSE)).body
    let number = 0
    const modern = async (method, params = {}, headers = {}) => {
        const response = await world.plugged.app.request('http://plugged.test/mcp', {
            method: 'POST',
            headers: {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': VERSION, 'Mcp-Method': method, ...(params.name ? {'Mcp-Name': params.name} : {}), ...headers},
            body: JSON.stringify({jsonrpc: '2.0', id: ++number, method, params: {...params, _meta: {'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {}}}}),
        })
        return {status: response.status, body: await response.json()}
    }
    const call = async (name, args) => (await modern('tools/call', {name, arguments: {project_id: id, ...args}})).body.result
    return {...world, user, key, id, modern, call, value: async (name, args) => (await call(name, args)).structuredContent}
}
