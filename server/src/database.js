// SPDX-License-Identifier: AGPL-3.0-only
// The database: one SQLite file (node:sqlite). Every change of the tables is a step in MIGRATIONS; the number of the last one that ran is kept
// in the file itself (user_version), so an older file is brought up to date at the start.
import {mkdirSync} from 'node:fs'
import {dirname} from 'node:path'
import {DatabaseSync} from 'node:sqlite'

const MIGRATIONS = [
    `
    create table users (
        id integer primary key autoincrement,
        name text not null,
        surname text not null,
        email text not null unique,
        password_hash text not null,
        admin integer not null default 0,
        approved integer not null default 0,
        created text,
        last_login text,
        login_count integer not null default 0,
        credentials_version integer not null default 0,
        must_change_password integer not null default 0,
        failed_logins integer not null default 0,
        locked_until text,
        disabled_rules text not null default '[]',
        theme text,
        professional integer not null default 0
    ) strict;
    create table sessions (
        id_hash text primary key,
        user_id integer not null references users(id) on delete cascade,
        credentials_version integer not null,
        created integer not null,
        seen integer not null
    ) strict, without rowid;
    create table groups (
        id integer primary key autoincrement,
        name text not null unique,
        created text,
        educational integer not null default 0
    ) strict;
    create table group_members (
        group_id integer not null references groups(id) on delete cascade,
        user_id integer not null references users(id) on delete cascade,
        primary key (group_id, user_id)
    ) strict, without rowid;
    create index group_members_user on group_members(user_id);
    create table group_owners (
        group_id integer not null references groups(id) on delete cascade,
        user_id integer not null references users(id) on delete cascade,
        primary key (group_id, user_id)
    ) strict, without rowid;
    create index group_owners_user on group_owners(user_id);
    create table projects (
        id integer primary key autoincrement,
        version integer not null default 0,
        document text not null,
        name text,
        updated text not null,
        deleted_at text,
        deleted_by integer,
        owner_id integer references users(id),
        public_key text
    ) strict;
    create index projects_owner on projects(owner_id);
    create table project_groups (
        project_id integer not null references projects(id) on delete cascade,
        group_id integer not null references groups(id) on delete cascade,
        primary key (project_id, group_id)
    ) strict, without rowid;
    create index project_groups_group on project_groups(group_id);
    create table project_versions (
        project_id integer not null references projects(id) on delete cascade,
        version integer not null,
        document text not null,
        name text,
        saved_at text not null,
        saved_by integer,
        primary key (project_id, version)
    ) strict;
    create table symbols (
        key text primary key,
        name text not null,
        category text not null,
        place integer not null default 1,
        builtin integer not null default 0,
        modified integer not null default 0,
        standard_version integer not null default 0,
        sort_order integer not null default 0,
        -- the rest as the API gives it: {parents, shapes, sock, details, een, wire, pins}
        drawing text not null,
        owner_id integer references users(id)
    ) strict;
    create table symbol_groups (
        symbol_key text not null references symbols(key) on delete cascade on update cascade,
        group_id integer not null references groups(id) on delete cascade,
        primary key (symbol_key, group_id)
    ) strict, without rowid;
    create table price_lists (
        id integer primary key autoincrement,
        owner_id integer not null references users(id) on delete cascade,
        name text not null,
        document text not null,
        version integer not null default 0,
        updated text not null
    ) strict;
    create table price_list_groups (
        price_list_id integer not null references price_lists(id) on delete cascade,
        group_id integer not null references groups(id) on delete cascade,
        primary key (price_list_id, group_id)
    ) strict, without rowid;
    create table customers (
        id integer primary key autoincrement,
        owner_id integer not null references users(id) on delete cascade,
        name text not null,
        document text not null,
        updated text not null
    ) strict;
    create table invoices (
        id integer primary key autoincrement,
        owner_id integer not null references users(id) on delete cascade,
        kind text not null,
        year integer not null,
        sequence integer not null,
        number text not null,
        date text not null,
        total text not null,
        client_name text,
        project_id integer,
        credit_for integer,
        paid text,
        created text not null,
        document text not null,
        unique (owner_id, kind, year, sequence)
    ) strict;
    create table sign_requests (
        id integer primary key autoincrement,
        token text not null unique,
        owner_id integer not null references users(id) on delete cascade,
        project_id integer not null,
        document text not null,
        created text not null,
        expires text not null,
        signed_at text,
        signer_name text,
        signature text
    ) strict;
    create table ai_clients (
        client_id text primary key,
        name text not null,
        redirect_uris text not null,
        created text not null
    ) strict;
    create table ai_tokens (
        hash text primary key,
        kind text not null check (kind in ('ACCESS', 'REFRESH', 'SPENT', 'PERSONAL')),
        user_id integer not null references users(id) on delete cascade,
        grant_id text not null,
        client_id text,
        name text not null,
        created text not null,
        last_used text,
        expires text
    ) strict;
    create index ai_tokens_user on ai_tokens(user_id);
    create index ai_tokens_grant on ai_tokens(grant_id);
    `,
]

/**
 * Opens (and makes) the database: {all, get, run, transaction, close}. `all`, `get` and `run` take the SQL and its values; a statement is
 * prepared once. `transaction(work)` runs `work` as a whole: when it throws, nothing of it is kept. Everything is synchronous, so two requests
 * never come in between each other within one transaction.
 */
export const openDatabase = (file) => {
    if (file !== ':memory:') mkdirSync(dirname(file), {recursive: true})
    const database = new DatabaseSync(file),
        statements = new Map(),
        prepare = (sql) => statements.get(sql) || (statements.set(sql, database.prepare(sql)), statements.get(sql))
    database.exec('pragma journal_mode = wal; pragma synchronous = full; pragma foreign_keys = on; pragma busy_timeout = 5000')
    let depth = 0
    const transaction = (work) => {
        // within another one: part of that one
        if (depth) return work()
        database.exec('begin immediate')
        depth++
        try {
            const result = work()
            if (typeof result?.then === 'function') throw new Error('a transaction cannot wait')
            database.exec('commit')
            return result
        } catch (error) {
            try {
                database.exec('rollback')
            } catch {
                // SQLite did it already (a full disk): the cause is the error above
            }
            throw error
        } finally {
            depth--
        }
    }
    const version = database.prepare('pragma user_version').get().user_version
    if (version > MIGRATIONS.length) throw new Error('the database was made by a newer version of Plugged')
    MIGRATIONS.slice(version).forEach((step, index) =>
        transaction(() => {
            database.exec(step)
            database.exec('pragma user_version = ' + (version + index + 1))
        }),
    )
    return {
        all: (sql, ...values) => prepare(sql).all(...values),
        get: (sql, ...values) => prepare(sql).get(...values),
        run: (sql, ...values) => prepare(sql).run(...values),
        transaction,
        close: () => database.close(),
    }
}
