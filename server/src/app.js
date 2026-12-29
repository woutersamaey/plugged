// SPDX-License-Identifier: AGPL-3.0-only
// The server: the parts put together, and which address belongs to which. `createApp(settings)` answers {app, start, close, ...parts}; the tests use
// it without a network.
import {Hono} from 'hono'
import {createAccounts} from './accounts/accounts.js'
import {createOwnAccount} from './accounts/own-account.js'
import {createThrottle} from './accounts/throttle.js'
import {createAssistants} from './ai/assistants.js'
import {createMcp} from './ai/mcp.js'
import {createBusiness} from './business/business.js'
import {openDatabase} from './database.js'
import {createGroups} from './groups/groups.js'
import {createLog} from './log.js'
import {createPriceLists} from './pricing/price-lists.js'
import {Problem} from './problems.js'
import {createPresence} from './projects/presence.js'
import {createProjects} from './projects/projects.js'
import {createSymbols} from './symbols/symbols.js'
import {accountRoutes, adminRoutes, authRoutes, groupRoutes} from './web/account-routes.js'
import {aiRoutes} from './web/ai-routes.js'
import {customerRoutes, invoiceRoutes, publicSignRoutes, signRequestRoutes} from './web/business-routes.js'
import {answerProblem, bodyLimit, idOf, securityHeaders, session} from './web/context.js'
import {priceListRoutes} from './web/price-list-routes.js'
import {projectRoutes} from './web/project-routes.js'
import {staticFiles} from './web/static.js'
import {adminSymbolRoutes, symbolRoutes} from './web/symbol-routes.js'

const DAY = 86_400_000

export const createApp = (settings, {now = Date.now, log = createLog(settings.logLevel)} = {}) => {
    const db = openDatabase(settings.database),
        throttle = createThrottle(settings, now),
        base = {db, settings, log, now},
        accounts = createAccounts({...base, throttle}),
        groups = createGroups({...base, accounts}),
        projects = createProjects({...base, accounts}),
        symbols = createSymbols({...base, accounts, groups}),
        priceLists = createPriceLists({...base, accounts, groups}),
        business = createBusiness({...base, accounts}),
        ownAccount = createOwnAccount({...base, accounts, groups, projects, symbols, priceLists, business}),
        presence = createPresence(settings.presenceTimeout, now),
        assistants = createAssistants({...base, accounts}),
        parts = {...base, throttle, accounts, groups, projects, symbols, priceLists, business, ...ownAccount, presence, assistants}
    parts.mcp = createMcp({...parts, version: settings.version, symbolsOf: (user) => symbols.list(user)})
    symbols.seed()
    const app = new Hono()
    app.onError(answerProblem(log))
    app.use(securityHeaders(settings), bodyLimit(settings), session(parts))
    app.use(async (c, next) => {
        const begin = performance.now()
        await next()
        if (c.req.path.startsWith('/api/')) log.debug(c.req.method + ' ' + c.req.path + ' ' + c.res.status + ' in ' + Math.round(performance.now() - begin) + ' ms' + (c.get('user') ? ' (user ' + c.get('user').id + ')' : ''))
    })
    app.get('/api/info', (c) => c.json({donateUrl: settings.donateUrl, contactEmail: settings.adminEmail}))
    app.route('/api/auth', authRoutes(parts))
    app.route('/api/account', accountRoutes(parts))
    app.route('/api/groups', groupRoutes(parts))
    app.route('/api/admin/symbols', adminSymbolRoutes(parts))
    app.route('/api/admin', adminRoutes(parts))
    app.route('/api/projects', projectRoutes(parts))
    app.route('/', aiRoutes(parts))
    app.route('/api/symbols', symbolRoutes(parts))
    app.route('/api/price-lists', priceListRoutes(parts))
    app.route('/api/customers', customerRoutes(parts))
    app.route('/api/invoices', invoiceRoutes(parts))
    app.route('/api/sign-requests', signRequestRoutes(parts))
    // the page of a QR code, for everybody with its secret; never cached, so every scan shows the newest version
    app.get('/api/public/schemas/:id', (c) => c.body(projects.publicDocument(idOf(c), c.req.header('x-schema-key')), 200, {'Content-Type': 'application/json'}))
    app.get('/api/public/symbols', (c) => c.json(symbols.standardSymbols()))
    app.route('/api/public/sign', publicSignRoutes(parts))
    app.all('/api/*', (c) => {
        if (!c.get('user')) throw new Problem(401, 'auth.signInRequired')
        throw new Problem(404, 'request.notFound')
    })
    app.use(staticFiles(settings.web))
    app.notFound((c) => c.text('Not found', 404))

    // what has to happen at the start and every day
    // (on a full disk nothing can be cleaned: the projects can still be read)
    const housekeeping = () => {
        for (const [what, clean] of Object.entries({trash: projects.purgeExpired, sessions: accounts.removeExpiredSessions, assistants: assistants.removeExpired}))
            try {
                clean()
            } catch (error) {
                log.error('Cleaning up the ' + what + ' failed: ' + error.message)
            }
    }
    let timer
    return {
        app,
        ...parts,
        start() {
            accounts.claimOwnerlessWork()
            accounts.announceSetup()
            housekeeping()
            timer = setInterval(housekeeping, DAY)
            timer.unref()
        },
        close() {
            clearInterval(timer)
            parts.mcp.close()
            db.close()
        },
    }
}
