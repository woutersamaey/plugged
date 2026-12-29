// SPDX-License-Identifier: AGPL-3.0-only
// The built pages of the editor. The files in assets/ have a name that changes with their content: a browser keeps them. Every other file is asked
// for again (with its ETag), so a new version is there at the next visit.
import {createHash} from 'node:crypto'
import {createReadStream, readdirSync, readFileSync, statSync} from 'node:fs'
import {extname, join, relative, sep} from 'node:path'
import {Readable} from 'node:stream'

const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json', '.wasm': 'application/wasm',
}
const listed = (folder) => readdirSync(folder, {recursive: true, withFileTypes: true}).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))

const decoded = (path) => {
    try {
        return decodeURIComponent(path)
    } catch {
        return path
    }
}
/** Answers the files of `folder` (read once at the start: a path that is not one of them does not exist). `pages`: addresses that show the editor. */
export const staticFiles = (folder, pages = ['/', '/oauth/authorize']) => {
    let files
    try {
        files = new Map(
            listed(folder).map((file) => {
                const {size, mtimeMs} = statSync(file)
                return ['/' + relative(folder, file).split(sep).join('/'), {file, size, etag: '"' + createHash('sha256').update(size < 5e6 ? readFileSync(file) : size + ':' + mtimeMs).digest('base64url').slice(0, 27) + '"'}]
            }),
        )
    } catch {
        files = new Map()
    }
    return async (c, next) => {
        if (!['GET', 'HEAD'].includes(c.req.method)) return next()
        const path = pages.includes(c.req.path) ? '/index.html' : decoded(c.req.path),
            found = files.get(path)
        if (!found) return next()
        const headers = {'Content-Type': TYPES[extname(path)] || 'application/octet-stream', ETag: found.etag, 'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'}
        if (c.req.header('if-none-match') === found.etag) return c.body(null, 304, headers)
        headers['Content-Length'] = String(found.size)
        return c.body(c.req.method === 'HEAD' ? null : Readable.toWeb(createReadStream(found.file)), 200, headers)
    }
}
