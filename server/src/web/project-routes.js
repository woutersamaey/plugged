// SPDX-License-Identifier: AGPL-3.0-only
// /api/projects: the stored projects of the signed-in user (projects/projects.js says who may do what). The version of a project is its ETag; a save
// carries it in If-Match (428 without it, 409 when somebody saved in between).
import {Hono} from 'hono'
import {fullName} from '../accounts/accounts.js'
import {Problem} from '../problems.js'
import {idOf, jsonOf, signedIn, textOf} from './context.js'

const etag = (version) => '"' + version + '"',
    nameOf = (c) => c.req.query('name')?.trim() || null,
    versionOf = (header) => {
        const match = /^\s*(?:W\/)?"?(\d+)"?\s*$/.exec(header || '')
        if (!match) throw new Problem(428, 'project.versionRequired')
        return Number(match[1])
    },
    windowOf = (value) => {
        const clean = String(value ?? '').replace(/[^A-Za-z0-9_-]/g, '')
        if (!clean || clean.length > 64) throw new Problem(400, 'project.invalidWindow')
        return clean
    }
const JSON_TYPE = {'Content-Type': 'application/json'}

export const projectRoutes = ({projects, presence}) => {
    const user = (c) => c.get('user'),
        created = (c, result) => c.json(result, 201, {ETag: etag(result.version)})
    return new Hono()
        .use(signedIn)
        .get('/', (c) => c.json(projects.summaries(user(c)).map((summary) => summary.id)))
        .get('/summaries', (c) => c.json(projects.summaries(user(c))))
        .get('/trash', (c) => c.json(projects.trash(user(c))))
        .delete('/trash/:id', (c) => (projects.purge(user(c), idOf(c)), c.body(null, 204)))
        .post('/', (c) => created(c, projects.create(user(c), textOf(c), nameOf(c))))
        .get('/:id', (c) => {
            const {document, version} = projects.read(user(c), idOf(c))
            return c.body(document, 200, {...JSON_TYPE, ETag: etag(version)})
        })
        .put('/:id', (c) => c.body(null, 204, {ETag: etag(projects.save(user(c), idOf(c), versionOf(c.req.header('if-match')), textOf(c), nameOf(c)))}))
        .delete('/:id', (c) => (projects.remove(user(c), idOf(c)), c.body(null, 200)))
        .post('/:id/untrash', (c) => c.json(projects.untrash(user(c), idOf(c))))
        .post('/:id/copy', (c) => created(c, projects.copy(user(c), idOf(c), nameOf(c))))
        .get('/:id/qr-key', (c) => c.json({key: projects.publicKey(user(c), idOf(c))}))
        .post('/:id/qr-key', (c) => c.json({key: projects.renewPublicKey(user(c), idOf(c))}))
        .get('/:id/versions', (c) => c.json(projects.history(user(c), idOf(c))))
        .get('/:id/versions/:version', (c) => c.body(projects.versionDocument(user(c), idOf(c), idOf(c, 'version')), 200, JSON_TYPE))
        .post('/:id/versions/:version/restore', (c) => {
            const version = projects.restoreVersion(user(c), idOf(c), idOf(c, 'version'))
            return c.json({version}, 200, {ETag: etag(version)})
        })
        .post('/:id/presence', (c) => {
            const id = idOf(c),
                {window, editing, seq} = jsonOf(c),
                {version, savedBy, savedById} = projects.currentVersion(user(c), id),
                others = presence.report(id, windowOf(window), {seq, userId: user(c).id, name: fullName(user(c)), editing: editing === true})
            return c.json({others: others.map(({userId, ...other}) => ({...other, me: userId === user(c).id})), version, savedBy, savedByMe: savedById === user(c).id})
        })
        .delete('/:id/presence', (c) => {
            const seq = c.req.query('seq')
            presence.leave(idOf(c), windowOf(c.req.query('window')), seq == null ? null : Number(seq))
            return c.body(null, 204)
        })
        .put('/:id/groups', (c) => c.json(projects.share(user(c), idOf(c), jsonOf(c).groupIds)))
}
