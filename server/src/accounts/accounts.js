// SPDX-License-Identifier: AGPL-3.0-only
// The user accounts: the administrator of the first start, registration, signing in and approval.
//  - As long as there is no administrator only `setup` is possible: it makes the administrator with the address of PLUGGED_ADMIN_EMAIL (which
//    cannot be chosen or changed). That one, the primary administrator, always stays administrator and cannot be removed.
//  - Anyone can register; the account cannot sign in until an administrator approved it.
//  - Too many wrong passwords in a row lock an account for a while; an administrator can unlock it earlier (see also throttle.js).
import {isEmail, normalizeEmail} from '../check.js'
import {forLog} from '../log.js'
import {Problem} from '../problems.js'
import {hashPassword, passwordMatches, randomText, readableText, sameSecret, sha256} from '../secrets.js'

const SETUP_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ',
    PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
/** The cookie of a signed-in browser. */
export const SESSION_COOKIE = 'plugged_session'

const toUser = (row) =>
    row && {
        id: row.id,
        name: row.name,
        surname: row.surname,
        email: row.email,
        passwordHash: row.password_hash,
        admin: !!row.admin,
        approved: !!row.approved,
        created: row.created,
        lastLogin: row.last_login,
        loginCount: row.login_count,
        credentialsVersion: row.credentials_version,
        mustChangePassword: !!row.must_change_password,
        failedLogins: row.failed_logins,
        lockedUntil: row.locked_until,
        disabledRules: JSON.parse(row.disabled_rules),
        theme: row.theme,
        professional: !!row.professional,
    }
export const fullName = (user) => (user.name + ' ' + user.surname).trim()

export const createAccounts = ({db, settings, log, throttle, now = Date.now}) => {
    const iso = () => new Date(now()).toISOString(),
        find = (id) => toUser(db.get('select * from users where id = ?', id)),
        existing = (id) => {
            const user = find(id)
            if (!user) throw new Problem(404, 'user.notFound', id)
            return user
        },
        findByEmail = (email) => toUser(db.get('select * from users where email = ?', normalizeEmail(email))),
        setupRequired = () => !db.get('select 1 from users where admin = 1 limit 1'),
        isPrimary = (user) => user.admin && user.email === settings.adminEmail,
        setupKey = settings.setupKey || readableText(SETUP_ALPHABET, 16),
        // compared with when the address is unknown, so a wrong address takes as long as a wrong password
        dummyHash = hashPassword('not-a-password-of-anyone'),
        endSessions = (userId, exceptHash = '') => db.run('delete from sessions where user_id = ? and id_hash <> ?', userId, exceptHash),
        endAssistants = (userId) => db.run('delete from ai_tokens where user_id = ?', userId),
        lockedUntil = (user) => {
            const until = user.lockedUntil ? Date.parse(user.lockedUntil) : 0
            return until > now() ? until : 0
        },
        insert = ({name, surname, email}, passwordHash, admin = false) =>
            find(Number(db.run('insert into users (name, surname, email, password_hash, admin, approved, created) values (?, ?, ?, ?, ?, ?, ?)', name, surname, email, passwordHash, +admin, +admin, iso()).lastInsertRowid)),
        setPassword = (id, hash, temporary) => {
            db.run('update users set password_hash = ?, must_change_password = ?, credentials_version = credentials_version + 1, failed_logins = 0, locked_until = null where id = ?', hash, +temporary, id)
            endAssistants(id)
        },
        isStudent = (userId) =>
            !!db.get(
                'select 1 from group_members m join groups g on g.id = m.group_id where m.user_id = ? and g.educational = 1 and not exists (select 1 from group_owners o where o.group_id = g.id and o.user_id = m.user_id) limit 1',
                userId,
            )
    const accounts = {
        find: existing,
        findOrNull: find,
        findByEmail,
        setupRequired,
        isPrimary,
        setupKey,
        all: () => db.all('select * from users order by approved, id').map(toUser),
        /** A student: a member (no owner) of a group in educational mode. He cannot validate a schema, nor import or export one. */
        isRestricted: (user) => !user.admin && isStudent(user.id),
        ownedGroupIds: (userId) => db.all('select g.id from groups g join group_owners o on o.group_id = g.id where o.user_id = ? order by g.name', userId).map((row) => row.id),
        /** An account as the API shows it: never the password. */
        view: (user, extra = {}) => ({
            id: user.id,
            name: user.name,
            surname: user.surname,
            email: user.email,
            admin: user.admin,
            approved: user.approved,
            created: user.created,
            primary: isPrimary(user),
            lastLogin: user.lastLogin,
            loginCount: user.loginCount,
            lockedUntil: lockedUntil(user) ? user.lockedUntil : null,
            mustChangePassword: user.mustChangePassword,
            professional: user.professional,
            ...extra,
        }),
        /** The signed-in user as the editor needs him: with what educational mode allows him and the groups he owns. */
        editorView: (user) => accounts.view(user, {restricted: accounts.isRestricted(user), ownedGroups: accounts.ownedGroupIds(user.id)}),
        /** The first start: makes the administrator. `given` is the setup key that the server printed in its log. */
        async setup(details, given) {
            if (!setupRequired()) throw new Problem(409, 'auth.setupDone')
            const clean = settings.setupKey ? String(given ?? '').trim() : String(given ?? '').trim().toUpperCase().replaceAll(' ', '-')
            if (!sameSecret(clean, setupKey)) {
                log.info('First start refused: wrong setup key')
                throw new Problem(403, 'auth.setupKeyWrong')
            }
            if (!isEmail(settings.adminEmail)) throw new Problem(409, 'auth.adminEmailMissing')
            const hash = await hashPassword(details.password)
            return db.transaction(() => {
                if (!setupRequired()) throw new Problem(409, 'auth.setupDone')
                // an account that registered with this address before it became the administrator's
                db.run('delete from users where email = ?', settings.adminEmail)
                const admin = insert({...details, email: settings.adminEmail}, hash, true)
                accounts.claimOwnerlessWork()
                log.info('Administrator account created (user ' + admin.id + ')')
                return admin
            })
        },
        /** Projects and own symbols without an owner go to the primary administrator, once there is one. */
        claimOwnerlessWork() {
            const admin = settings.adminEmail && findByEmail(settings.adminEmail)
            if (!admin?.admin) return
            db.run('update projects set owner_id = ? where owner_id is null', admin.id)
            db.run("update symbols set owner_id = ? where owner_id is null and builtin = 0 and key not like 'std:%' and key not like 'del:%'", admin.id)
        },
        async register(details) {
            if (setupRequired()) throw new Problem(409, 'auth.setupRequired')
            const hash = await hashPassword(details.password)
            return db.transaction(() => {
                if (findByEmail(details.email)) throw new Problem(409, 'auth.emailTaken')
                const user = insert(details, hash)
                log.info('User ' + user.id + ' registered, waiting for approval')
                return user
            })
        },
        /**
         * The account with this address and password. A locked account is refused even with the right password. The password is checked before the
         * approval, so "not approved yet" is only said to whoever knows the password.
         */
        async authenticate(address, password) {
            const email = normalizeEmail(address),
                matches = await passwordMatches(password, findByEmail(email)?.passwordHash || (await dummyHash)),
                user = findByEmail(email)
            if (!user) {
                throttle.checkUnknown(email)
                log.info('Sign-in refused for ' + forLog(email) + ': unknown address')
                throttle.recordUnknown(email)
                throw new Problem(401, 'auth.badCredentials')
            }
            const locked = lockedUntil(user)
            if (locked) throw throttle.locked(locked)
            if (!matches) {
                // an expired lockout starts the count over
                const failures = (user.lockedUntil ? 0 : user.failedLogins) + 1,
                    until = failures >= throttle.maxFailedLogins ? now() + throttle.lockout : 0
                db.run('update users set failed_logins = ?, locked_until = ? where id = ?', until ? 0 : failures, until ? new Date(until).toISOString() : null, user.id)
                log.info('Sign-in refused for ' + forLog(email) + ': wrong password' + (until ? '; account locked' : ''))
                throw until ? throttle.locked(until) : new Problem(401, 'auth.badCredentials')
            }
            if (!user.approved) throw new Problem(403, 'auth.notApproved')
            return user
        },
        /** The user chooses a new password; the current one proves it is him. His other sessions and his assistants end. */
        async changePassword(id, current, wanted) {
            const user = existing(id)
            if (!(await passwordMatches(current, user.passwordHash))) throw new Problem(403, 'auth.currentPasswordWrong')
            if (await passwordMatches(wanted, user.passwordHash)) throw new Problem(400, 'auth.passwordUnchanged')
            setPassword(id, await hashPassword(wanted), false)
            endSessions(id)
            log.info('User ' + id + ' changed his password')
            return existing(id)
        },
        passwordMatches: (user, password) => passwordMatches(password, user.passwordHash),
        /** An administrator gives an account a temporary password, which he passes on himself. */
        async resetPassword(actingId, id) {
            if (actingId === id) throw new Problem(400, 'users.resetOwnPassword')
            if (isPrimary(existing(id))) throw new Problem(403, 'users.resetPrimaryPassword')
            const temporary = readableText(PASSWORD_ALPHABET, 12)
            setPassword(id, await hashPassword(temporary), true)
            endSessions(id)
            log.info('User ' + id + ' got a temporary password from administrator ' + actingId)
            return temporary
        },
        unlock(id) {
            existing(id)
            db.run('update users set failed_logins = 0, locked_until = null where id = ?', id)
            return existing(id)
        },
        approve(id) {
            existing(id)
            db.run('update users set approved = 1 where id = ?', id)
            log.info('User ' + id + ' approved')
            return existing(id)
        },
        /** Makes an account administrator (also approving it) or an ordinary user again. Nobody takes the role away from himself. */
        setAdmin(actingId, id, admin) {
            const user = existing(id)
            if (!admin && user.admin) {
                if (isPrimary(user)) throw new Problem(409, 'user.primaryAdmin')
                if (id === actingId) throw new Problem(409, 'user.cannotDemoteSelf')
            }
            db.run('update users set admin = ?, approved = max(approved, ?) where id = ?', +admin, +admin, id)
            log.info('User ' + id + ' is ' + (admin ? 'administrator' : 'an ordinary user') + ' now (by user ' + actingId + ')')
            return existing(id)
        },
        /** Removes an account (also to turn down a registration); its projects and symbols go to the administrator who does it. */
        remove(actingId, id) {
            if (existing(id).admin) throw new Problem(409, 'user.adminCannotBeDeleted')
            db.transaction(() => {
                db.run('update projects set owner_id = ? where owner_id = ?', actingId, id)
                db.run('update symbols set owner_id = ? where owner_id = ?', actingId, id)
                db.run('delete from users where id = ?', id)
            })
            log.info('User ' + id + ' deleted; his projects and symbols now belong to user ' + actingId)
        },
        /** `change`: {disabledRules, theme, professional} of the own account. */
        setPreferences(id, change) {
            if ('disabledRules' in change) db.run('update users set disabled_rules = ? where id = ?', JSON.stringify([...new Set(change.disabledRules)].sort()), id)
            if ('theme' in change) db.run('update users set theme = ? where id = ?', change.theme, id)
            if ('professional' in change) db.run('update users set professional = ? where id = ?', +change.professional, id)
            return existing(id)
        },
        endAssistants,
        // ---- sessions: kept in the database, so a restart signs nobody out; only a hash of the id is stored
        /** A new session of a user who just signed in: its id for the cookie. */
        startSession(user) {
            const id = randomText()
            db.run('insert into sessions (id_hash, user_id, credentials_version, created, seen) values (?, ?, ?, ?, ?)', sha256(id), user.id, user.credentialsVersion, now(), now())
            return id
        },
        /** Counts the sign-in of an account. */
        recordLogin(id) {
            db.run('update users set last_login = ?, login_count = login_count + 1, failed_logins = 0, locked_until = null where id = ?', iso(), id)
            return existing(id)
        },
        /** The user of a session, or null: when it expired, the password changed since, or the account is gone or no longer approved. */
        userOfSession(id) {
            if (!id) return null
            const hash = sha256(id),
                session = db.get('select * from sessions where id_hash = ?', hash)
            if (!session) return null
            const user = find(session.user_id)
            if (now() - session.seen > settings.sessionTimeout || !user?.approved || user.credentialsVersion !== session.credentials_version) {
                db.run('delete from sessions where id_hash = ?', hash)
                return null
            }
            if (now() - session.seen > 60_000) db.run('update sessions set seen = ? where id_hash = ?', now(), hash)
            return user
        },
        endSession: (id) => id && db.run('delete from sessions where id_hash = ?', sha256(id)),
        removeExpiredSessions: () => db.run('delete from sessions where seen < ?', now() - settings.sessionTimeout),
        /** Printed at the start as long as the administrator still has to be made. */
        announceSetup() {
            if (!settings.adminEmail) return log.warn('PLUGGED_ADMIN_EMAIL is not set: no administrator can be created, so nobody can sign in')
            if (!setupRequired()) return
            if (settings.setupKey) return log.warn('No administrator yet: create it in the browser with the setup key of PLUGGED_SETUP_KEY')
            log.warn('No administrator yet. Open Plugged in the browser and create the administrator account with this setup key: ' + setupKey)
        },
    }
    return accounts
}
