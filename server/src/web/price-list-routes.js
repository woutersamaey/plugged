// SPDX-License-Identifier: AGPL-3.0-only
// /api/price-lists: the price lists of the offertes (pricing/price-lists.js). Saves carry the base version in If-Match.
import {Hono} from 'hono'
import {idOf, jsonOf, signedIn} from './context.js'

const versionOf = (header) => {
    const match = /^\s*(?:W\/)?"?(\d+)"?\s*$/.exec(header || '')
    return match ? Number(match[1]) : -1
}

export const priceListRoutes = ({priceLists}) => {
    const user = (c) => c.get('user'),
        id = (c) => idOf(c, 'id', 'priceList.notFound')
    return new Hono()
        .use(signedIn)
        .get('/', (c) => c.json(priceLists.list(user(c))))
        .get('/groups', (c) => c.json(priceLists.groupsFor(user(c))))
        .get('/:id', (c) => c.json(priceLists.get(user(c), id(c))))
        .post('/', (c) => c.json(priceLists.create(user(c), jsonOf(c)), 201))
        .put('/:id', (c) => c.json(priceLists.save(user(c), id(c), versionOf(c.req.header('if-match')), jsonOf(c))))
        .delete('/:id', (c) => (priceLists.delete(user(c), id(c)), c.body(null, 204)))
}
