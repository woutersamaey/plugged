// SPDX-License-Identifier: AGPL-3.0-only
// The groups with which projects and symbols are shared. An administrator makes them and chooses members and owners; an owner (a teacher) or an
// administrator switches the educational mode.
import {Problem} from '../problems.js'

export const createGroups = ({db, log, accounts, now = Date.now}) => {
    const people = (table, id) => db.all(`select u.id, u.name, u.surname, u.email from ${table} t join users u on u.id = t.user_id where t.group_id = ? order by u.surname, u.name, u.id`, id),
        view = (group) => {
            const owners = new Set(people('group_owners', group.id).map((user) => user.id))
            return {id: group.id, name: group.name, educational: !!group.educational, members: people('group_members', group.id).map((user) => ({...user, owner: owners.has(user.id)}))}
        },
        find = (id) => {
            const group = db.get('select * from groups where id = ?', id)
            if (!group) throw new Problem(404, 'group.notFound')
            return group
        },
        nameTaken = (name, except = -1) => {
            // (lower() of SQLite only knows ASCII)
            if (db.all('select id, name from groups').some((group) => group.id !== except && group.name.toLowerCase() === name.toLowerCase())) throw new Problem(409, 'group.nameTaken', name)
        },
        refs = (rows) => rows.map(({id, name}) => ({id, name})),
        all = () => db.all('select * from groups order by name')
    return {
        all: () => all().map(view),
        /** The groups a user can share with: his own; for an administrator every group. */
        shareableBy: (user) => refs(user.admin ? all() : db.all('select g.* from groups g join group_members m on m.group_id = g.id where m.user_id = ? order by g.name', user.id)),
        /** The groups whose educational mode this user may switch, with their members. */
        manageableBy: (user) => (user.admin ? all() : db.all('select g.* from groups g join group_owners o on o.group_id = g.id where o.user_id = ? order by g.name', user.id)).map(view),
        create(name) {
            nameTaken(name)
            const id = Number(db.run('insert into groups (name, created) values (?, ?)', name, new Date(now()).toISOString()).lastInsertRowid)
            log.info('Group ' + id + ' created')
            return view(find(id))
        },
        rename(id, name) {
            find(id)
            nameTaken(name, id)
            db.run('update groups set name = ? where id = ?', name, id)
            return view(find(id))
        },
        /** Its projects and symbols stay with their owners; they are no longer shared with it. */
        remove(id) {
            find(id)
            db.run('delete from groups where id = ?', id)
            log.info('Group ' + id + ' deleted')
        },
        addMember(id, userId) {
            find(id)
            accounts.find(userId)
            db.run('insert or ignore into group_members (group_id, user_id) values (?, ?)', id, userId)
            return view(find(id))
        },
        /** An owner who is no longer a member is no owner any more either. */
        removeMember(id, userId) {
            find(id)
            db.transaction(() => ['group_owners', 'group_members'].forEach((table) => db.run(`delete from ${table} where group_id = ? and user_id = ?`, id, userId)))
            return view(find(id))
        },
        /** Makes a user an owner (and a member), or takes the ownership away (he stays a member). */
        setOwner(id, userId, owner) {
            find(id)
            accounts.find(userId)
            db.transaction(() => {
                if (!owner) return db.run('delete from group_owners where group_id = ? and user_id = ?', id, userId)
                ;['group_members', 'group_owners'].forEach((table) => db.run(`insert or ignore into ${table} (group_id, user_id) values (?, ?)`, id, userId))
            })
            return view(find(id))
        },
        setEducational(user, id, educational) {
            find(id)
            if (!user.admin && !accounts.ownedGroupIds(user.id).includes(id)) throw new Problem(403, 'group.notOwner')
            db.run('update groups set educational = ? where id = ?', +educational, id)
            return view(find(id))
        },
    }
}
