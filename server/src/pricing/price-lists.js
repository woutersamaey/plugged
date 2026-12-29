// SPDX-License-Identifier: AGPL-3.0-only
// The price lists of the offertes: a user sees his own lists and those shared with his groups; only the owner edits, shares or deletes a list
// (others can copy it in the editor). Every save checks the version it is based on and refuses with 409 when the list changed in between.
import {fullName} from '../accounts/accounts.js'
import {Problem} from '../problems.js'

const MAX_LISTS_PER_USER = 50,
    MAX_NAME_LENGTH = 200

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

export const createPriceLists = ({db, log, accounts, now = Date.now}) => {
    const iso = () => new Date(now()).toISOString(),
        rowOf = (id) => db.get('select * from price_lists where id = ?', id),
        groupsOfList = (id) => db.all('select g.id, g.name from price_list_groups pg join groups g on g.id = pg.group_id where pg.price_list_id = ? order by g.name', id),
        userGroupIds = (userId) => new Set(db.all('select group_id from group_members where user_id = ?', userId).map((row) => row.group_id)),
        visible = (user, id) => {
            const row = rowOf(id)
            if (!row) throw new Problem(404, 'priceList.notFound')
            if (row.owner_id === user.id) return row
            const mine = userGroupIds(user.id)
            if (!groupsOfList(id).some((group) => mine.has(group.id))) throw new Problem(404, 'priceList.notFound')
            return row
        },
        own = (user, id) => {
            const row = visible(user, id)
            if (row.owner_id !== user.id) throw new Problem(403, 'priceList.notOwner')
            return row
        },
        summaryOf = (row, user) => {
            const mine = row.owner_id === user.id,
                ownerUser = mine ? null : accounts.findOrNull(row.owner_id)
            return {
                id: row.id,
                name: row.name,
                mine,
                owner: mine ? null : ownerUser ? fullName(ownerUser) : '',
                groups: groupsOfList(row.id),
                updated: row.updated,
            }
        },
        fullOf = (row, user) => ({...summaryOf(row, user), version: row.version, document: JSON.parse(row.document)}),
        checkedName = (save) => {
            const name = typeof save?.name === 'string' ? save.name.replace(/\p{Cc}/gu, ' ').trim() : ''
            if (!name) throw new Problem(400, 'priceList.nameRequired')
            return name.slice(0, MAX_NAME_LENGTH)
        },
        checkedDocument = (save) => {
            if (!isObject(save?.document)) throw new Problem(400, 'priceList.invalid')
            return JSON.stringify(save.document)
        },
        groupsFor = (user) =>
            accounts.isRestricted(user)
                ? []
                : db.all('select g.id, g.name from groups g join group_members m on m.group_id = g.id where m.user_id = ? order by g.name', user.id),
        checkedGroups = (user, present, requested) => {
            if (requested != null && !Array.isArray(requested)) throw new Problem(403, 'priceList.groupNotAllowed')
            const allowed = new Set(groupsFor(user).map((group) => group.id)),
                result = new Set()
            for (const id of requested || []) {
                if (!Number.isInteger(id)) throw new Problem(403, 'priceList.groupNotAllowed')
                // a group the owner left stays allowed if the list is already shared with it, so saving the list still works
                if (!allowed.has(id) && !present.has(id)) throw new Problem(403, 'priceList.groupNotAllowed')
                if (db.get('select 1 from groups where id = ?', id)) result.add(id)
            }
            return result
        },
        setGroups = (id, groupIds) => {
            db.run('delete from price_list_groups where price_list_id = ?', id)
            for (const groupId of groupIds) db.run('insert or ignore into price_list_groups (price_list_id, group_id) values (?, ?)', id, groupId)
        }

    return {
        list: (user) =>
            db
                .all(
                    'select distinct p.id, p.owner_id, p.name, p.updated from price_lists p left join price_list_groups pg on pg.price_list_id = p.id left join group_members m on m.group_id = pg.group_id where p.owner_id = ? or m.user_id = ? order by p.name',
                    user.id,
                    user.id,
                )
                .map((row) => summaryOf(row, user)),
        groupsFor,
        get: (user, id) => fullOf(visible(user, id), user),
        create(user, save) {
            return db.transaction(() => {
                if (db.get('select count(*) as count from price_lists where owner_id = ?', user.id).count >= MAX_LISTS_PER_USER)
                    throw new Problem(409, 'priceList.tooMany', MAX_LISTS_PER_USER)
                const name = checkedName(save),
                    document = checkedDocument(save),
                    groupIds = checkedGroups(user, new Set(), save?.groupIds),
                    id = Number(db.run('insert into price_lists (owner_id, name, document, version, updated) values (?, ?, ?, 0, ?)', user.id, name, document, iso()).lastInsertRowid)
                setGroups(id, groupIds)
                log.info('User ' + user.id + ' made price list ' + id)
                return fullOf(rowOf(id), user)
            })
        },
        save(user, id, version, save) {
            return db.transaction(() => {
                const row = own(user, id)
                if (row.version !== version) throw new Problem(409, 'priceList.changed')
                const present = new Set(groupsOfList(id).map((group) => group.id)),
                    name = checkedName(save),
                    document = checkedDocument(save),
                    groupIds = checkedGroups(user, present, save?.groupIds)
                db.run('update price_lists set name = ?, document = ?, version = ?, updated = ? where id = ?', name, document, version + 1, iso(), id)
                setGroups(id, groupIds)
                return fullOf(rowOf(id), user)
            })
        },
        delete(user, id) {
            own(user, id)
            db.run('delete from price_lists where id = ?', id)
            log.info('User ' + user.id + ' removed price list ' + id)
        },
        /** The user's own price lists with the names of the groups they are shared with, for account export. */
        exportOwnedBy: (userId) =>
            db.all('select id, name, updated, document from price_lists where owner_id = ? order by id', userId).map((row) => ({
                name: row.name,
                updated: row.updated,
                sharedWith: groupsOfList(row.id).map((group) => group.name),
                document: JSON.parse(row.document),
            })),
    }
}
