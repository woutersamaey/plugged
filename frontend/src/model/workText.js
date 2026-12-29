// SPDX-License-Identifier: AGPL-3.0-only
// What the jobs of the work list are called, for the page Overzicht and for an assistant (server/src/ai): the same words. `t`: the translations.

// as many names as fit on a line or two
const NAMES = 4

/** A text that differs for one and for many. */
export const counted = (t, key, count, params = {}) => t(key + (count === 1 ? '.one' : '.many'), {count, ...params})

/** What a job is called, and in a few words what to do about it: {title, text}. */
export const jobText = (t, job, rowOf) => {
    const names = (job.circuits || []).map((id) => rowOf.get(id)?.title).filter(Boolean),
        listed = names.slice(0, NAMES).join(', ') + (names.length > NAMES ? ' …' : ''),
        params = {board: job.board || '', name: names[0] || ''}
    if (job.kind === 'rule') {
        if (!job.told) return {title: job.issues[0].msg, text: job.count > 1 ? counted(t, 'work.andMore', job.count - 1) : ''}
        const key = 'work.rules.' + job.rule.replace('.', '_') + (job.rule === 'kring.dedicated' && job.level !== 'error' ? '_warn' : '')
        return {title: counted(t, key + '.title', job.count, params), text: [t(key + '.text', params), listed].filter(Boolean).join(' ')}
    }
    const fields = job.fields?.map((field) => t('footer.fields.' + field)).join(', '),
        notes = job.notes?.slice(0, 2).map(({id, text}) => (rowOf.get(id)?.title || '') + ': ' + text)
    return {title: counted(t, 'work.' + job.kind + '.title', job.count, params), text: notes ? notes.join(' · ') + (job.notes.length > 2 ? ' …' : '') : t('work.' + job.kind + '.text', {...params, fields: fields || ''})}
}
