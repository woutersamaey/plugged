// SPDX-License-Identifier: AGPL-3.0-only
// The rights of a user over his own data (GDPR): a copy of everything stored about and by him (exportOf), and removing his account with
// everything that belongs to him (removeAccount).
import {Problem} from '../problems.js'

export const createOwnAccount = ({db, log, accounts, groups, projects, symbols, priceLists, business, now = Date.now}) => ({
    /** Everything stored about and by the user (without password or project history; projects of others shared with him are left out). */
    exportOf(user) {
        const current = accounts.findOrNull(user.id)
        if (!current) throw new Problem(401, 'auth.signInRequired')
        const exportedProjects = projects.exportOwnedBy(current.id),
            exportedSymbols = symbols.exportOwnedBy(current.id),
            exportedPriceLists = priceLists.exportOwnedBy(current.id),
            exportedBusiness = business.exportOwnedBy(current.id)
        log.info('User ' + current.id + ' exported his data (' + exportedProjects.length + ' project(s), ' + exportedSymbols.length + ' symbol(s))')
        return {
            exportedAt: new Date(now()).toISOString(),
            application: 'Plugged',
            account: {
                name: current.name,
                surname: current.surname,
                email: current.email,
                created: current.created,
                lastLogin: current.lastLogin,
                loginCount: current.loginCount,
                admin: current.admin,
                approved: current.approved,
                theme: current.theme || 'marine',
                professional: current.professional,
                disabledRules: [...current.disabledRules].sort(),
            },
            groups: groups.ofUser(current.id),
            projects: exportedProjects,
            symbols: exportedSymbols,
            priceLists: exportedPriceLists,
            ...exportedBusiness,
        }
    },
    /** Removes the account, confirmed with his password, and all his projects, own symbols, price lists, business data, sessions and assistants. */
    async removeAccount(user, password) {
        const current = accounts.findOrNull(user.id)
        if (!current) throw new Problem(401, 'auth.signInRequired')
        if (!(await accounts.passwordMatches(current, password))) throw new Problem(403, 'auth.currentPasswordWrong')
        if (accounts.isPrimary(current)) throw new Problem(409, 'account.primaryCannotLeave')
        const {removedProjects, removedSymbols} = db.transaction(() => {
            const removedProjects = projects.removeOwnedBy(current.id),
                removedSymbols = symbols.removeOwnedBy(current.id)
            // foreign keys cascade sessions, group memberships/ownerships, price lists, customers, invoices, sign requests and AI tokens
            db.run('delete from users where id = ?', current.id)
            return {removedProjects, removedSymbols}
        })
        log.info('User ' + current.id + ' removed his account (' + removedProjects + ' project(s), ' + removedSymbols + ' symbol(s) removed)')
    },
})
