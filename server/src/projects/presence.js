// SPDX-License-Identifier: AGPL-3.0-only
// Who has which project open right now, kept in memory. Every editor with a stored project open reports itself regularly; a report older than the
// timeout counts as gone. One entry per browser window. Every message of a window has a number that only goes up (seq): a report that was still on
// its way when the window left is ignored, or it would bring the window back.
export const createPresence = (timeout, now = Date.now) => {
    const projects = new Map(),
        left = new Map(),
        of = (map, id) => map.get(id) || (map.set(id, new Map()), map.get(id)),
        others = (id, window) => {
            const windows = projects.get(id) || new Map()
            for (const [name, entry] of windows) if (entry.seen < now() - timeout) windows.delete(name)
            return [...windows].filter(([name]) => name !== window).map(([, entry]) => entry).sort((a, b) => a.since - b.since)
        }
    return {
        /** This window has the project open; answers the others in it: [{userId, name, editing, since}]. */
        report(id, window, {seq, userId, name, editing}) {
            const leaves = of(left, id)
            for (const [key, leave] of leaves) if (leave.at < now() - timeout) leaves.delete(key)
            const leave = leaves.get(window)
            if (!(seq != null && leave && seq < leave.seq)) {
                const windows = of(projects, id)
                windows.set(window, {userId, name, editing, since: windows.get(window)?.since ?? now(), seen: now()})
            }
            return others(id, window).map((entry) => ({userId: entry.userId, name: entry.name, editing: entry.editing, since: new Date(entry.since).toISOString()}))
        },
        leave(id, window, seq) {
            if (seq != null && !(of(left, id).get(window)?.seq >= seq)) of(left, id).set(window, {seq, at: now()})
            projects.get(id)?.delete(window)
        },
    }
}
