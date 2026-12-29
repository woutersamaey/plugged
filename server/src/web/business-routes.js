// SPDX-License-Identifier: AGPL-3.0-only
// /api/customers, /api/invoices, /api/sign-requests (for the signed-in user) and /api/public/sign (the link the client signs on without an account).
import {Hono} from 'hono'
import {Problem} from '../problems.js'
import {idOf, jsonOf, signedIn} from './context.js'

const queryProject = (c, required, key) => {
    const value = c.req.query('project')
    if (value == null || value === '') {
        if (required) throw new Problem(400, key)
        return null
    }
    if (!/^\d{1,15}$/.test(value)) throw new Problem(400, key)
    return Number(value)
}

export const customerRoutes = ({business}) => {
    const user = (c) => c.get('user'),
        id = (c) => idOf(c, 'id', 'customer.notFound')
    return new Hono()
        .use(signedIn)
        .get('/', (c) => c.json(business.customers(user(c))))
        .post('/', (c) => c.json(business.createCustomer(user(c), jsonOf(c)), 201))
        .put('/:id', (c) => c.json(business.saveCustomer(user(c), id(c), jsonOf(c))))
        .delete('/:id', (c) => (business.deleteCustomer(user(c), id(c)), c.body(null, 204)))
}

export const invoiceRoutes = ({business}) => {
    const user = (c) => c.get('user'),
        id = (c) => idOf(c, 'id', 'invoice.notFound')
    return new Hono()
        .use(signedIn)
        .get('/', (c) => c.json(business.invoices(user(c), queryProject(c, false, 'invoice.invalid'))))
        .get('/:id', (c) => c.json(business.invoice(user(c), id(c))))
        .post('/', (c) => c.json(business.issue(user(c), jsonOf(c)), 201))
        .put('/:id/paid', (c) => c.json(business.setPaid(user(c), id(c), jsonOf(c).paid)))
}

export const signRequestRoutes = ({business}) => {
    const user = (c) => c.get('user'),
        id = (c) => idOf(c, 'id', 'signing.notFound')
    return new Hono()
        .use(signedIn)
        .get('/', (c) => c.json(business.signRequests(user(c), queryProject(c, true, 'signing.invalid'))))
        .post('/', (c) => c.json(business.createSignRequest(user(c), jsonOf(c)), 201))
        .delete('/:id', (c) => (business.deleteSignRequest(user(c), id(c)), c.body(null, 204)))
}

export const publicSignRoutes = ({business}) =>
    new Hono()
        .get('/:token', (c) => c.json(business.publicSignRequest(c.req.param('token'))))
        .post('/:token', (c) => c.json(business.sign(c.req.param('token'), jsonOf(c))))
