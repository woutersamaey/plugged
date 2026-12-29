// SPDX-License-Identifier: AGPL-3.0-only
// /api/auth (signing in and out, registration, the first start), /api/account (the own account), /api/groups and /api/admin (users and groups).
import {Hono} from 'hono'
import {deleteCookie, setCookie} from 'hono/cookie'
import {SESSION_COOKIE} from '../accounts/accounts.js'
import {checked, emailRule, nameRule, passwordRule} from '../check.js'
import {Problem} from '../problems.js'
import {administrator, idOf, jsonOf, signedIn} from './context.js'

const THEMES = ['marine', 'werkbank', 'helder'],
    RULE = /^[a-z][A-Za-z]{0,24}(\.[a-z][A-Za-z]{0,24})?$/
const NAMES = {name: nameRule('auth.nameRequired'), surname: nameRule('auth.surnameRequired')}

export const authRoutes = ({accounts, throttle, settings}) => {
    const signIn = (c, account) => {
        const user = accounts.recordLogin(account.id)
        setCookie(c, SESSION_COOKIE, accounts.startSession(user), {path: '/', httpOnly: true, sameSite: 'Lax', secure: settings.secureCookies || c.get('visitor').secure})
        return c.json(accounts.editorView(user))
    }
    return new Hono()
        .get('/status', (c) => c.json({setupRequired: accounts.setupRequired(), adminEmail: settings.adminEmail, user: c.get('user') ? accounts.editorView(c.get('user')) : null, desktop: false}))
        .post('/setup', async (c) => {
            const {address} = c.get('visitor'),
                body = jsonOf(c)
            throttle.checkAddress(address)
            throttle.recordAddress(address)
            if (!accounts.setupRequired()) throw new Problem(409, 'auth.setupDone')
            return signIn(c, await accounts.setup(checked(body, {...NAMES, password: passwordRule}), body.setupKey))
        })
        .post('/register', async (c) => {
            const {address} = c.get('visitor'),
                details = checked(jsonOf(c), {...NAMES, email: emailRule, password: passwordRule})
            throttle.checkAddress(address)
            throttle.recordAddress(address)
            return c.json(accounts.view(await accounts.register(details)), 201)
        })
        .post('/login', async (c) => {
            const {address} = c.get('visitor'),
                {email, password} = jsonOf(c)
            throttle.checkAddress(address)
            try {
                return signIn(c, await accounts.authenticate(email, String(password ?? '')))
            } catch (error) {
                // "not approved yet" knew the password
                if (error instanceof Problem && error.status !== 403) throttle.recordAddress(address)
                throw error
            }
        })
        .put('/password', signedIn, async (c) => {
            const {currentPassword, newPassword} = jsonOf(c),
                user = await accounts.changePassword(c.get('user').id, currentPassword, passwordRule(newPassword))
            // the other sessions ended; this one goes on
            setCookie(c, SESSION_COOKIE, accounts.startSession(user), {path: '/', httpOnly: true, sameSite: 'Lax', secure: settings.secureCookies || c.get('visitor').secure})
            return c.json(accounts.editorView(user))
        })
        .post('/logout', (c) => {
            accounts.endSession(deleteCookie(c, SESSION_COOKIE, {path: '/', secure: settings.secureCookies || c.get('visitor').secure}))
            return c.body(null, 204)
        })
}

export const accountRoutes = ({accounts, settings, exportOf, removeAccount}) =>
    new Hono()
        .use(signedIn)
        .get('/export', (c) => c.body(JSON.stringify(exportOf(c.get('user')), null, 2), 200, {'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="plugged-mijn-gegevens.json"'}))
        .get('/rules', (c) => c.json({disabled: c.get('user').disabledRules}))
        .put('/rules', (c) => {
            const {disabled} = jsonOf(c)
            if (!Array.isArray(disabled) || disabled.length > 200 || !disabled.every((rule) => typeof rule === 'string' && RULE.test(rule))) throw new Problem(400, 'account.invalidRules')
            return c.json({disabled: accounts.setPreferences(c.get('user').id, {disabledRules: disabled}).disabledRules})
        })
        .get('/theme', (c) => c.json({theme: c.get('user').theme || THEMES[0]}))
        .put('/theme', (c) => {
            const {theme} = jsonOf(c)
            if (!THEMES.includes(theme)) throw new Problem(400, 'account.invalidTheme')
            return c.json({theme: accounts.setPreferences(c.get('user').id, {theme}).theme})
        })
        .get('/professional', (c) => c.json({professional: c.get('user').professional}))
        .put('/professional', (c) => c.json({professional: accounts.setPreferences(c.get('user').id, {professional: jsonOf(c).professional === true}).professional}))
        .delete('/', async (c) => {
            await removeAccount(c.get('user'), jsonOf(c).password)
            deleteCookie(c, SESSION_COOKIE, {path: '/', secure: settings.secureCookies || c.get('visitor').secure})
            return c.body(null, 204)
        })

export const groupRoutes = ({groups}) =>
    new Hono()
        .use(signedIn)
        .get('/', (c) => c.json(groups.shareableBy(c.get('user'))))
        .get('/owned', (c) => c.json(groups.manageableBy(c.get('user'))))
        .put('/:id/educational', (c) => c.json(groups.setEducational(c.get('user'), idOf(c), jsonOf(c).educational === true)))

const groupName = (value) => {
    const name = String(value ?? '').trim()
    if (!name) throw new Problem(400, 'group.nameRequired')
    if (name.length > 100) throw new Problem(400, 'group.nameTooLong', 100)
    return name
}
export const adminRoutes = ({accounts, groups}) => {
    const view = (user) => accounts.view(user)
    return new Hono()
        .use(administrator)
        .get('/users', (c) => c.json(accounts.all().map(view)))
        .post('/users/:id/approve', (c) => c.json(view(accounts.approve(idOf(c)))))
        .post('/users/:id/password', async (c) => c.json({password: await accounts.resetPassword(c.get('user').id, idOf(c))}))
        .post('/users/:id/unlock', (c) => c.json(view(accounts.unlock(idOf(c)))))
        .put('/users/:id/admin', (c) => c.json(view(accounts.setAdmin(c.get('user').id, idOf(c), jsonOf(c).admin === true))))
        .delete('/users/:id', (c) => (accounts.remove(c.get('user').id, idOf(c)), c.body(null, 204)))
        .get('/groups', (c) => c.json(groups.all()))
        .post('/groups', (c) => c.json(groups.create(groupName(jsonOf(c).name)), 201))
        .put('/groups/:id', (c) => c.json(groups.rename(idOf(c), groupName(jsonOf(c).name))))
        .delete('/groups/:id', (c) => (groups.remove(idOf(c)), c.body(null, 204)))
        .put('/groups/:id/members/:user', (c) => c.json(groups.addMember(idOf(c), idOf(c, 'user'))))
        .delete('/groups/:id/members/:user', (c) => c.json(groups.removeMember(idOf(c), idOf(c, 'user'))))
        .put('/groups/:id/owners/:user', (c) => c.json(groups.setOwner(idOf(c), idOf(c, 'user'), true)))
        .delete('/groups/:id/owners/:user', (c) => c.json(groups.setOwner(idOf(c), idOf(c, 'user'), false)))
}
