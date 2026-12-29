// SPDX-License-Identifier: AGPL-3.0-only
// The stored projects, and who may do what with them:
//  - see, open and save: the owner, the members of a group it is shared with, and the primary administrator (who sees everything);
//  - delete, and choose the groups: the owner and the primary administrator. An owner shares only with his own groups.
// A project the user may not see answers 404, as if it did not exist. A save names the version it is based on: when somebody saved in between it is
// refused (409). Every save is kept as a version. Deleting puts a project in the trash; after a while it is removed for good.
import {fullName} from '../accounts/accounts.js'
import {Problem} from '../problems.js'
import {randomText, sameSecret} from '../secrets.js'
import {checkedDocument, isEmptyDocument} from './document.js'

const COLUMNS = 'p.id, p.version, p.name, p.updated, p.deleted_at, p.owner_id'

export const createProjects = ({db, settings, log, accounts, now = Date.now}) => {
    const iso = () => new Date(now()).toISOString(),
        seesAll = (user) => accounts.isPrimary(user),
        groupsOfUser = (userId) => new Set(db.all('select group_id from group_members where user_id = ?', userId).map((row) => row.group_id)),
        groupsOfProject = (id) => db.all('select g.id, g.name from project_groups pg join groups g on g.id = pg.group_id where pg.project_id = ? order by g.name', id),
        notFound = (id) => new Problem(404, 'project.notFound', id),
        row = (id) => db.get('select ' + COLUMNS + ', p.public_key from projects p where p.id = ?', id),
        canManage = (user, project) => seesAll(user) || project.owner_id === user.id,
        canOpen = (user, project) => {
            if (canManage(user, project)) return true
            const mine = groupsOfUser(user.id)
            return groupsOfProject(project.id).some((group) => mine.has(group.id))
        },
        openable = (user, id) => {
            const project = row(id)
            if (!project || project.deleted_at || !canOpen(user, project)) throw notFound(id)
            return project
        },
        trashed = (user, id) => {
            const project = row(id)
            if (!project?.deleted_at || !canManage(user, project)) throw notFound(id)
            return project
        },
        nameOf = (userId) => {
            const user = userId == null ? null : accounts.findOrNull(userId)
            return user ? fullName(user) : null
        },
        summaryOf = (user, project) => {
            const owner = project.owner_id == null ? null : accounts.findOrNull(project.owner_id),
                mine = project.owner_id === user.id
            return {id: project.id, name: project.name, updated: project.deleted_at || project.updated, owner: owner && {id: owner.id, name: fullName(owner)}, groups: groupsOfProject(project.id).map(({id, name}) => ({id, name})), mine, canManage: mine || seesAll(user)}
        },
        remember = (id, version, document, name, userId) => {
            if (!settings.projectHistory) return
            db.run('insert into project_versions (project_id, version, document, name, saved_at, saved_by) values (?, ?, ?, ?, ?, ?)', id, version, document, name, iso(), userId)
            db.run('delete from project_versions where project_id = ? and version not in (select version from project_versions where project_id = ? order by version desc limit ?)', id, id, settings.projectHistory)
        },
        insert = (user, document, name) => {
            if (settings.maxProjectsPerUser && db.get('select count(*) as count from projects where owner_id = ?', user.id).count >= settings.maxProjectsPerUser) throw new Problem(403, 'project.quotaReached', settings.maxProjectsPerUser)
            const id = Number(db.run('insert into projects (document, name, updated, owner_id) values (?, ?, ?, ?)', document, name, iso(), user.id).lastInsertRowid)
            remember(id, 0, document, name, user.id)
            return {id, version: 0}
        },
        // the next version of a project (a save without a name keeps none, as the document has none)
        store = (user, project, document, name) => {
            const version = project.version + 1
            db.run('update projects set document = ?, name = ?, version = ?, updated = ? where id = ?', document, name, version, iso(), project.id)
            remember(project.id, version, document, name, user.id)
            return version
        }
    const projects = {
        summaries: (user) =>
            (seesAll(user)
                ? db.all('select ' + COLUMNS + ' from projects p where p.deleted_at is null order by p.id')
                : db.all('select ' + COLUMNS + ' from projects p where p.deleted_at is null and (p.owner_id = ? or exists (select 1 from project_groups pg join group_members m on m.group_id = pg.group_id where pg.project_id = p.id and m.user_id = ?)) order by p.id', user.id, user.id)
            ).map((project) => summaryOf(user, project)),
        summary: (user, id) => summaryOf(user, openable(user, id)),
        trash: (user) => db.all('select ' + COLUMNS + ' from projects p where p.deleted_at is not null and (? or p.owner_id = ?) order by p.deleted_at desc', +seesAll(user), user.id).map((project) => summaryOf(user, project)),
        /** {document (text), version}. */
        read(user, id) {
            const {version} = openable(user, id)
            return {document: db.get('select document from projects where id = ?', id).document, version}
        },
        create(user, text, name = null) {
            const document = checkedDocument(text)
            if (accounts.isRestricted(user) && !isEmptyDocument(document)) throw new Problem(403, 'project.importNotAllowed')
            const created = db.transaction(() => insert(user, text, name))
            log.info('Created project ' + created.id + ' of user ' + user.id)
            return created
        },
        /** A copy as a new project of the user. A student only copies his own. */
        copy(user, id, name = null) {
            const original = openable(user, id)
            if (accounts.isRestricted(user) && original.owner_id !== user.id) throw new Problem(403, 'project.importNotAllowed')
            return db.transaction(() => insert(user, projects.read(user, id).document, name ?? original.name))
        },
        /** Saves a project based on version `expected`; answers the new version. */
        save(user, id, expected, text, name = null) {
            return db.transaction(() => {
                const project = openable(user, id)
                if (project.version !== expected) {
                    log.info('Save of project ' + id + ' by user ' + user.id + ' refused: based on version ' + expected + ', the database has ' + project.version)
                    throw new Problem(409, 'project.changedElsewhere', id)
                }
                checkedDocument(text)
                const version = store(user, project, text, name)
                log.info('Saved project ' + id + ' by user ' + user.id + ' (version ' + version + ')')
                return version
            })
        },
        history: (user, id) => {
            const project = openable(user, id)
            return db
                .all('select version, name, saved_at, saved_by, length(document) as size from project_versions where project_id = ? order by version desc', id)
                .map((entry) => ({version: entry.version, name: entry.name, savedAt: entry.saved_at, savedBy: nameOf(entry.saved_by), size: entry.size, current: entry.version === project.version}))
        },
        /** The document (text) of one version. */
        versionDocument(user, id, version) {
            openable(user, id)
            const entry = db.get('select document from project_versions where project_id = ? and version = ?', id, version)
            if (!entry) throw new Problem(404, 'project.versionNotFound', version)
            return entry.document
        },
        /** Saves an older version again as the newest one; answers the new version. */
        restoreVersion: (user, id, version) =>
            db.transaction(() => {
                const project = openable(user, id),
                    document = projects.versionDocument(user, id, version),
                    {name} = db.get('select name from project_versions where project_id = ? and version = ?', id, version)
                return store(user, project, document, name)
            }),
        /** The version a project has now and who saved it: {version, savedById, savedBy} (null when it is not known). */
        currentVersion(user, id) {
            const {version} = openable(user, id),
                savedById = db.get('select saved_by from project_versions where project_id = ? and version = ?', id, version)?.saved_by ?? null
            return {version, savedById, savedBy: nameOf(savedById)}
        },
        /** Into the trash. A number that does not exist is fine: there is nothing to delete. */
        remove(user, id) {
            const project = row(id)
            if (!project || (project.deleted_at && canManage(user, project))) return
            openable(user, id)
            if (!canManage(user, project)) throw new Problem(403, 'project.notOwner')
            db.run('update projects set deleted_at = ?, deleted_by = ? where id = ?', iso(), user.id, id)
            log.info('Project ' + id + ' put in the trash by user ' + user.id)
        },
        untrash(user, id) {
            trashed(user, id)
            db.run('update projects set deleted_at = null, deleted_by = null where id = ?', id)
            return projects.summary(user, id)
        },
        /** Removes a project in the trash for good, with its history. */
        purge(user, id) {
            trashed(user, id)
            db.run('delete from projects where id = ?', id)
            log.info('Project ' + id + ' removed for good by user ' + user.id)
        },
        purgeExpired() {
            if (!settings.trashDays) return
            const {changes} = db.run('delete from projects where deleted_at < ?', new Date(now() - settings.trashDays * 86_400_000).toISOString())
            if (changes) log.info(changes + ' project(s) longer than ' + settings.trashDays + ' days in the trash removed for good')
        },
        /** Shares a project with exactly these groups. Groups the user cannot choose stay as they are. */
        share(user, id, groupIds) {
            return db.transaction(() => {
                const project = openable(user, id)
                if (!canManage(user, project)) throw new Problem(403, 'project.notOwner')
                if (groupIds != null && !Array.isArray(groupIds)) throw new Problem(400, 'request.invalid')
                const wanted = new Set(groupIds || []),
                    present = new Set(groupsOfProject(id).map((group) => group.id)),
                    allowed = user.admin ? null : groupsOfUser(user.id)
                for (const group of wanted) if (!db.get('select 1 from groups where id = ?', group)) throw new Problem(400, 'group.notFound')
                if (allowed && [...wanted].some((group) => !allowed.has(group) && !present.has(group))) throw new Problem(403, 'group.notMember')
                for (const group of present) if (!wanted.has(group) && (!allowed || allowed.has(group))) db.run('delete from project_groups where project_id = ? and group_id = ?', id, group)
                for (const group of wanted) db.run('insert or ignore into project_groups (project_id, group_id) values (?, ?)', id, group)
                return projects.summary(user, id)
            })
        },
        /** The secret of the QR code; made the first time, the same after that, so a printed code stays valid. */
        publicKey(user, id) {
            const {public_key: key} = openable(user, id)
            return key || projects.newPublicKey(id)
        },
        newPublicKey(id) {
            const key = randomText()
            db.run('update projects set public_key = ? where id = ?', key, id)
            return key
        },
        /** A new secret: the codes printed before stop working. */
        renewPublicKey(user, id) {
            if (!canManage(user, openable(user, id))) throw new Problem(403, 'project.notOwnerQrKey')
            return projects.newPublicKey(id)
        },
        /** The newest document for somebody who is not signed in, with the secret of the QR code. Every other case is the same 404. */
        publicDocument(id, key) {
            const project = row(id)
            if (!project || project.deleted_at || !project.public_key || !sameSecret(project.public_key, key)) throw notFound(id)
            // the sheets, not the quote or what somebody noted about the circuits
            const {quote: _quote, checks: _checks, ...document} = JSON.parse(db.get('select document from projects where id = ?', id).document)
            return JSON.stringify(document)
        },
        ownedBy: (userId) => db.all('select id, name, updated, document from projects where owner_id = ? and deleted_at is null order by id', userId),
        /** All projects of a user (including those in the trash), with their shared group names, for account export. */
        exportOwnedBy: (userId) =>
            db.all('select id, name, updated, deleted_at, document from projects where owner_id = ? order by id', userId).map((project) => ({
                number: project.id,
                name: project.name,
                updated: project.updated,
                ...(project.deleted_at ? {inTrashSince: project.deleted_at} : {}),
                sharedWith: groupsOfProject(project.id).map((group) => group.name),
                document: JSON.parse(project.document),
            })),
        /** Removes all projects of a user (including those in the trash and their history), for account deletion. */
        removeOwnedBy: (userId) => db.run('delete from projects where owner_id = ?', userId).changes,
    }
    return projects
}
