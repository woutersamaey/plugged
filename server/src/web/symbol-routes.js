// SPDX-License-Identifier: AGPL-3.0-only
// /api/symbols (the catalog for the signed-in user) and /api/admin/symbols (catalog download, changes and release checks for administrators).
import {Hono} from 'hono'
import {CATALOG_FILE} from '../symbols/catalog.js'
import {administrator, jsonOf, signedIn} from './context.js'

export const symbolRoutes = ({symbols}) => {
    const user = (c) => c.get('user')
    return new Hono()
        .use(signedIn)
        .get('/', (c) => c.json(symbols.list(user(c))))
        .get('/groups', (c) => c.json(symbols.groupsFor(user(c))))
        .get('/template', (c) => c.json(symbols.template()))
        .post('/restore', (c) => c.json(symbols.restoreAll(user(c))))
        .get('/:key', (c) => c.json(symbols.get(user(c), c.req.param('key'))))
        .put('/:key', (c) => c.json(symbols.save(user(c), c.req.param('key'), jsonOf(c))))
        .delete('/:key', (c) => (symbols.delete(user(c), c.req.param('key')), c.body(null, 204)))
        .post('/:key/standard', (c) => c.json(symbols.makeStandard(user(c), c.req.param('key'))))
        .post('/:key/restore', (c) => c.json(symbols.restore(user(c), c.req.param('key'))))
}

export const adminSymbolRoutes = ({symbols}) =>
    new Hono()
        .use(administrator)
        .get('/catalog', (c) => c.body(symbols.catalogJson(), 200, {'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${CATALOG_FILE}"`}))
        .get('/catalog/problems', (c) => c.json(symbols.catalogProblems()))
        .get('/catalog/changes', (c) => c.json(symbols.catalogChanges()))
