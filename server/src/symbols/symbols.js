// SPDX-License-Identifier: AGPL-3.0-only
// The symbol catalog: the standard symbols (shared by everyone, edited/deleted/restored only by administrators) and the own symbols of users
// (shared with any number of the owner's groups; members who are not students in educational mode can edit them; only the owner or an
// administrator shares or deletes them). Hidden rows (std:, del:) keep chosen standards and deleted-standard markers.
import {randomBytes} from 'node:crypto'
import {fullName} from '../accounts/accounts.js'
import {Problem} from '../problems.js'
import {
    CATALOG_FILE,
    catalogProblems,
    CHOSEN_STANDARD_PREFIX,
    DEFAULT_CATEGORY,
    DELETED_MARKER_PREFIX,
    ELEMENT_KEYS,
    findStandard,
    isHidden,
    normalizeDrawing,
    normalizeSocket,
    orderOfStandard,
    sameDefinition,
    STANDARD_SYMBOLS,
    validateSymbol,
    VERSION,
    writeCatalog,
} from './catalog.js'

/** Own symbols sort after all standard symbols. */
const CUSTOM_SORT_ORDER = 100_000

const compareIgnoreCase = (a, b) => {
    const left = a.toLowerCase(),
        right = b.toLowerCase()
    return left < right ? -1 : left > right ? 1 : 0
}

export const createSymbols = ({db, log, accounts}) => {
    const rowOf = (key) => db.get('select * from symbols where key = ?', key),
        allRows = () => db.all('select * from symbols'),
        exists = (key) => !!db.get('select 1 from symbols where key = ?', key),
        groupsBySymbol = (keys) => {
            const map = new Map()
            if (!keys.length) return map
            for (const row of db.all('select sg.symbol_key, g.id, g.name from symbol_groups sg join groups g on g.id = sg.group_id')) {
                let list = map.get(row.symbol_key)
                if (!list) map.set(row.symbol_key, (list = []))
                list.push({id: row.id, name: row.name})
            }
            for (const list of map.values()) list.sort((a, b) => compareIgnoreCase(a.name, b.name) || a.id - b.id)
            return map
        },
        groupsOf = (key) =>
            db
                .all('select g.id, g.name from symbol_groups sg join groups g on g.id = sg.group_id where sg.symbol_key = ?', key)
                .sort((a, b) => compareIgnoreCase(a.name, b.name) || a.id - b.id),
        ownerNamesFor = (rows) => {
            const names = new Map()
            for (const row of rows) {
                if (row.owner_id == null || names.has(row.owner_id)) continue
                const owner = accounts.findOrNull(row.owner_id)
                if (owner) names.set(row.owner_id, fullName(owner))
            }
            return names
        },
        // upsert instead of INSERT OR REPLACE, which in SQLite deletes the row first and would cascade-delete symbol_groups
        upsert = (row) =>
            db.run(
                'insert into symbols (key, name, category, place, builtin, modified, standard_version, sort_order, drawing, owner_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
                    'on conflict(key) do update set name = excluded.name, category = excluded.category, place = excluded.place, builtin = excluded.builtin, ' +
                    'modified = excluded.modified, standard_version = excluded.standard_version, sort_order = excluded.sort_order, drawing = excluded.drawing, owner_id = excluded.owner_id',
                row.key,
                row.name,
                row.category,
                row.place,
                row.builtin,
                row.modified,
                row.standard_version,
                row.sort_order,
                row.drawing,
                row.owner_id,
            ),
        rowToDto = (row) => {
            const drawing = JSON.parse(row.drawing)
            let details = drawing.details
            if (details == null) details = !!(row.builtin && findStandard(row.key)?.details)
            return {
                k: row.key,
                name: row.name,
                cat: row.category,
                parents: drawing.parents || [],
                place: !!row.place,
                shapes: drawing.shapes || [],
                sock: drawing.sock ?? null,
                v: row.standard_version,
                builtin: !!row.builtin,
                modified: !!row.modified,
                details: details === true,
                een: drawing.een ?? null,
                wire: drawing.wire ?? null,
                pins: drawing.pins ?? null,
                groups: null,
                editable: null,
                shareable: null,
                owner: null,
            }
        },
        dtoToRow = (symbol, {builtin = false, modified = false, standardVersion = 0, sortOrder = CUSTOM_SORT_ORDER, ownerId = null, defaultParents = ELEMENT_KEYS} = {}) => ({
            key: symbol.k,
            name: symbol.name.trim(),
            category: typeof symbol.cat === 'string' && symbol.cat.trim() ? symbol.cat.trim() : DEFAULT_CATEGORY,
            place: +(symbol.place !== false),
            builtin: +builtin,
            modified: +modified,
            standard_version: standardVersion,
            sort_order: sortOrder,
            drawing: JSON.stringify(normalizeDrawing(symbol, defaultParents)),
            owner_id: ownerId,
        }),
        asStandardRow = (standard) =>
            dtoToRow(standard, {builtin: true, modified: false, standardVersion: VERSION, sortOrder: orderOfStandard(standard.k), ownerId: null, defaultParents: []}),
        standardOf = (key) => {
            const catalog = findStandard(key)
            if (!catalog) return null
            const chosenRow = rowOf(CHOSEN_STANDARD_PREFIX + key)
            if (!chosenRow) return catalog
            const chosen = rowToDto(chosenRow)
            return {...chosen, k: key, v: catalog.v, builtin: true, modified: false}
        },
        accessOf = (user) => {
            const memberGroups = new Set(db.all('select group_id from group_members where user_id = ?', user.id).map((row) => row.group_id)),
                editableGroups = user.admin
                    ? new Set(db.all('select id from groups').map((row) => row.id))
                    : accounts.isRestricted(user)
                      ? new Set()
                      : memberGroups,
                owns = (row) => row.owner_id != null && row.owner_id === user.id,
                sharedWithAny = (shared, allowed) => shared.some((group) => allowed.has(group.id)),
                sees = (row, shared) => {
                    if (row.builtin || owns(row)) return true
                    if (sharedWithAny(shared, memberGroups) || (user.admin && shared.length > 0)) return true
                    return row.owner_id == null && user.admin
                },
                shares = (row, shared) => !row.builtin && (owns(row) || (user.admin && sees(row, shared))),
                edits = (row, shared) => (row.builtin ? user.admin : owns(row) || sharedWithAny(shared, editableGroups) || shares(row, shared))
            return {user, admin: user.admin, memberGroups, editableGroups, sees, edits, shares}
        },
        requireAdmin = (access) => {
            if (!access.admin) throw new Problem(403, 'symbol.standardAdminOnly')
        },
        notFound = (key) => new Problem(404, 'symbol.notFound', key),
        forUser = (row, access, shared, ownerNames) => ({
            ...rowToDto(row),
            groups: row.builtin ? null : shared,
            editable: access.edits(row, shared),
            shareable: access.shares(row, shared),
            owner: row.owner_id == null ? null : ownerNames.get(row.owner_id) ?? null,
        }),
        findVisible = (access, key) => {
            if (isHidden(key)) throw notFound(key)
            const row = rowOf(key)
            if (!row) throw notFound(key)
            const shared = groupsOf(key)
            if (!access.sees(row, shared)) throw notFound(key)
            return {row, shared}
        },
        sharing = (access, currentGroups, requestedIds) => {
            const result = new Set()
            // groups the user cannot share with (e.g. a group he left) keep their state
            for (const group of currentGroups) if (!access.editableGroups.has(group.id)) result.add(group.id)
            const currentIds = new Set(currentGroups.map((group) => group.id))
            for (const id of requestedIds) {
                if (!access.editableGroups.has(id)) {
                    if (currentIds.has(id)) continue
                    throw new Problem(403, 'symbol.groupNotAllowed')
                }
                if (!db.get('select 1 from groups where id = ?', id)) throw new Problem(403, 'symbol.groupNotAllowed')
                result.add(id)
            }
            return result
        },
        setGroups = (key, groupIds) => {
            db.run('delete from symbol_groups where symbol_key = ?', key)
            for (const id of groupIds) db.run('insert or ignore into symbol_groups (symbol_key, group_id) values (?, ?)', key, id)
        },
        forRelease = (standard, shipped, standardKeys) => {
            const parents = (standard.parents || []).filter((parent) => standardKeys.has(parent))
            let sock = standard.sock
            if (sock != null && shipped.sock != null) sock = normalizeSocket({...shipped.sock, ...sock})
            return {...standard, parents, sock}
        }

    const symbols = {
        /**
         * Ensures the standard symbols are in the database: new ones are added, unedited ones of an older catalog version or different
         * drawing are updated, unedited ones that left the catalog are removed, and edited or deleted ones stay as the user left them.
         */
        seed() {
            const added = [],
                updated = [],
                keptEdited = [],
                keptOwnStandard = [],
                deleted = [],
                removed = []
            db.transaction(() => {
                for (const standard of STANDARD_SYMBOLS) {
                    const key = standard.k
                    if (exists(DELETED_MARKER_PREFIX + key)) {
                        deleted.push(key)
                        continue
                    }
                    const stored = rowOf(key),
                        current = standardOf(key)
                    if (exists(CHOSEN_STANDARD_PREFIX + key) && !sameDefinition(current, standard)) keptOwnStandard.push(key)
                    if (!stored) {
                        upsert(asStandardRow(current))
                        added.push(key)
                        continue
                    }
                    const differs = stored.standard_version < VERSION || !sameDefinition(rowToDto(stored), current)
                    if (!differs) continue
                    if (stored.builtin && !stored.modified) {
                        upsert(asStandardRow(current))
                        updated.push(key)
                    } else keptEdited.push(key)
                }
                for (const row of allRows()) {
                    if (!isHidden(row.key) && row.builtin && !row.modified && !findStandard(row.key)) {
                        db.run('delete from symbols where key = ?', row.key)
                        removed.push(row.key)
                    }
                }
            })
            log.info(
                'Standard symbols: catalog ' +
                    CATALOG_FILE +
                    ' has ' +
                    STANDARD_SYMBOLS.length +
                    ' symbols; ' +
                    added.length +
                    ' added, ' +
                    updated.length +
                    ' updated to the catalog, ' +
                    removed.length +
                    ' removed (no longer in the catalog)',
            )
            if (updated.length) log.info('    updated to the catalog: [' + updated.join(', ') + ']')
            if (removed.length) log.info('    removed: [' + removed.join(', ') + ']')
            if (keptEdited.length) log.info('    kept, because a user edited them ("Standaard herstellen" in Componenten gives them the catalog drawing): [' + keptEdited.join(', ') + ']')
            if (keptOwnStandard.length) log.info('    this installation keeps its own standard (chosen with "Maak standaard"), not the catalog drawing: [' + keptOwnStandard.join(', ') + ']')
            if (deleted.length) log.info('    deleted by a user, not put back: [' + deleted.join(', ') + ']')
        },
        /** The groups the user can share a symbol with ({id, name}): his own (none for a student); all for an administrator. */
        groupsFor(user) {
            const access = accessOf(user),
                list = access.admin
                    ? db.all('select id, name from groups order by name')
                    : db.all('select g.id, g.name from groups g join group_members m on m.group_id = g.id where m.user_id = ? order by g.name', user.id)
            return list.filter((group) => access.editableGroups.has(group.id))
        },
        /** The symbols the user sees: standard symbols first (catalog order), then own and group symbols by name. */
        list(user) {
            const access = accessOf(user),
                rows = allRows().filter((row) => !isHidden(row.key)),
                groupsMap = groupsBySymbol(rows.map((row) => row.key)),
                visible = rows
                    .filter((row) => access.sees(row, groupsMap.get(row.key) || []))
                    .sort((a, b) => a.sort_order - b.sort_order || compareIgnoreCase(a.name, b.name)),
                names = ownerNamesFor(visible)
            return visible.map((row) => forUser(row, access, groupsMap.get(row.key) || [], names))
        },
        /** The standard symbols for somebody who is not signed in (QR code page). */
        standardSymbols: () =>
            allRows()
                .filter((row) => row.builtin && !isHidden(row.key))
                .sort((a, b) => a.sort_order - b.sort_order || compareIgnoreCase(a.name, b.name))
                .map((row) => ({...rowToDto(row), groups: null, editable: false, shareable: false, owner: null})),
        get(user, key) {
            const access = accessOf(user),
                {row, shared} = findVisible(access, key)
            return forUser(row, access, shared, ownerNamesFor([row]))
        },
        /** A new empty symbol of the user to start from: fresh key and default parents. */
        template: () => ({
            k: 'custom:' + randomBytes(6).toString('hex'),
            name: '',
            cat: DEFAULT_CATEGORY,
            parents: [...ELEMENT_KEYS],
            place: true,
            shapes: [],
            sock: null,
            v: 0,
            builtin: false,
            modified: false,
            details: false,
            een: null,
            wire: null,
            pins: null,
            groups: null,
            editable: null,
            shareable: null,
            owner: null,
        }),
        /** Creates or updates a symbol. */
        save(user, key, symbol) {
            validateSymbol(key, symbol)
            return db.transaction(() => {
                const access = accessOf(user),
                    standard = standardOf(key),
                    stored = rowOf(key),
                    storedGroups = stored ? groupsOf(key) : []
                if (standard || stored?.builtin) {
                    requireAdmin(access)
                } else if (stored) {
                    if (!access.sees(stored, storedGroups)) throw notFound(key)
                    if (!access.edits(stored, storedGroups)) throw new Problem(403, 'symbol.notEditable', key)
                }
                const candidate = {...symbol, k: key}
                if (standard) {
                    db.run('delete from symbols where key = ?', DELETED_MARKER_PREFIX + key)
                    const row = dtoToRow(candidate, {
                        builtin: true,
                        standardVersion: stored ? stored.standard_version : VERSION,
                        sortOrder: orderOfStandard(key),
                        ownerId: null,
                    })
                    row.modified = +!sameDefinition(rowToDto(row), standard)
                    upsert(row)
                } else if (stored?.builtin) {
                    // a retired standard symbol that survived seeding because a user had edited it stays a modified builtin symbol
                    const row = dtoToRow(candidate, {
                        builtin: true,
                        modified: true,
                        standardVersion: stored.standard_version,
                        sortOrder: stored.sort_order,
                        ownerId: null,
                    })
                    upsert(row)
                } else {
                    const requestedIds = new Set((symbol.groups || []).map((group) => group.id)),
                        nextGroups = !stored || access.shares(stored, storedGroups) ? sharing(access, storedGroups, requestedIds) : new Set(storedGroups.map((group) => group.id)),
                        row = dtoToRow(candidate, {
                            builtin: false,
                            modified: false,
                            standardVersion: 0,
                            sortOrder: CUSTOM_SORT_ORDER,
                            ownerId: stored ? stored.owner_id : user.id,
                        })
                    upsert(row)
                    setGroups(key, nextGroups)
                }
                const saved = rowOf(key),
                    savedGroups = groupsOf(key),
                    result = forUser(saved, access, savedGroups, ownerNamesFor([saved]))
                log.info('Saved symbol ' + result.k + ' (modified=' + result.modified + ')')
                return result
            })
        },
        /** Deletes a symbol. Deleting a standard symbol leaves a hidden del: marker so seeding does not put it back. */
        delete(user, key) {
            db.transaction(() => {
                const access = accessOf(user),
                    {row, shared} = findVisible(access, key)
                if (row.builtin) requireAdmin(access)
                else if (!access.shares(row, shared)) throw new Problem(403, 'symbol.ownerOnly')
                db.run('delete from symbols where key = ?', key)
                if (row.builtin) {
                    upsert({
                        key: DELETED_MARKER_PREFIX + key,
                        name: row.name,
                        category: row.category,
                        place: 0,
                        builtin: 0,
                        modified: 0,
                        standard_version: 0,
                        sort_order: CUSTOM_SORT_ORDER,
                        drawing: JSON.stringify({parents: [], shapes: [], sock: null, details: false, een: null, wire: null, pins: null}),
                        owner_id: null,
                    })
                }
                log.info('Deleted symbol ' + key)
            })
        },
        /** Makes the current drawing of a standard symbol its new standard (stored in hidden row std:<key>). */
        makeStandard(user, key) {
            return db.transaction(() => {
                const access = accessOf(user)
                requireAdmin(access)
                const {row} = findVisible(access, key)
                if (!findStandard(key)) throw new Problem(409, 'symbol.onlyStandardCanBecomeStandard', key)
                upsert({
                    key: CHOSEN_STANDARD_PREFIX + key,
                    name: row.name,
                    category: row.category,
                    place: row.place,
                    builtin: 0,
                    modified: 0,
                    standard_version: 0,
                    sort_order: CUSTOM_SORT_ORDER,
                    drawing: row.drawing,
                    owner_id: null,
                })
                db.run('update symbols set modified = 0 where key = ?', key)
                log.info('Current drawing of symbol ' + key + ' is now its standard')
                const saved = rowOf(key)
                return forUser(saved, access, groupsOf(key), ownerNamesFor([saved]))
            })
        },
        /** Puts a standard symbol back to its standard drawing (also when edited or deleted). */
        restore(user, key) {
            return db.transaction(() => {
                const access = accessOf(user)
                requireAdmin(access)
                if (isHidden(key)) throw notFound(key)
                const standard = standardOf(key)
                if (!standard) {
                    if (exists(key)) throw new Problem(409, 'symbol.ownHasNoStandard', key)
                    throw notFound(key)
                }
                db.run('delete from symbols where key = ?', DELETED_MARKER_PREFIX + key)
                upsert(asStandardRow(standard))
                log.info('Restored symbol ' + key + ' to its standard drawing')
                const saved = rowOf(key)
                return forUser(saved, access, groupsOf(key), ownerNamesFor([saved]))
            })
        },
        /** Puts all standard symbols back to their standard drawings; own symbols stay untouched. */
        restoreAll(user) {
            const access = accessOf(user)
            requireAdmin(access)
            db.transaction(() => {
                for (const standard of STANDARD_SYMBOLS) {
                    db.run('delete from symbols where key = ?', DELETED_MARKER_PREFIX + standard.k)
                    upsert(asStandardRow(standardOf(standard.k)))
                }
            })
            const all = symbols.list(user)
            log.info('Restored all standard symbols (' + all.length + ' symbols in the catalog)')
            return all
        },
        /** The release catalog (every standard symbol in catalog order, using chosen standards where set). */
        catalog() {
            const standardKeys = new Set(STANDARD_SYMBOLS.map((symbol) => symbol.k))
            return STANDARD_SYMBOLS.map((shipped) => forRelease(standardOf(shipped.k), shipped, standardKeys))
        },
        catalogJson: () => writeCatalog(symbols.catalog()),
        catalogProblems: () => catalogProblems(symbols.catalog()),
        catalogChanges: () => symbols.catalog().filter((standard) => !sameDefinition(standard, findStandard(standard.k))),
        /** Own symbols of a user with the names of the groups they are shared with, for account export. */
        exportOwnedBy(userId) {
            const rows = db.all('select * from symbols where owner_id = ? order by key', userId),
                groupsMap = groupsBySymbol(rows.map((row) => row.key))
            return rows.map((row) => ({...rowToDto(row), sharedWith: (groupsMap.get(row.key) || []).map((group) => group.name)}))
        },
        /** Removes all own symbols of a user (called when deleting his own account). */
        removeOwnedBy: (userId) => db.run('delete from symbols where owner_id = ?', userId).changes,
    }
    return symbols
}
