// SPDX-License-Identifier: AGPL-3.0-only
// How a tool of an assistant works on a project: with the same model as the editor (frontend/src/model), so Controleer, the work list and the test
// round say and do the same in both. A change is read, made and saved in one go on the newest version: nobody's work gets lost in between.
import {normalizeProject} from '../../../frontend/src/app/projectDocument.js'
import {loadAllLanguages, setLanguage, t} from '../../../frontend/src/i18n/translate.js'
import {circuitRows} from '../../../frontend/src/model/circuitRows.js'
import {mergeProjects, isSound} from '../../../frontend/src/model/merge.js'
import {keepOrphanSymbols} from '../../../frontend/src/model/project.js'
import {verify} from '../../../frontend/src/model/rules.js'
import {workList} from '../../../frontend/src/model/workList.js'
import {embedSymbols, setLibrary} from '../../../frontend/src/symbols/symbolLibrary.js'
import {checkedDocument} from '../projects/document.js'

await loadAllLanguages()

/** What a tool refuses: the message tells the assistant what to do instead. */
export class Refused extends Error {}

// the picture of a plan behind a page is large and says nothing to an assistant: he sees that there is one
const KEPT = '(picture kept)'
const withoutPictures = (document) => ({...document, ...(document.sit ? {sit: document.sit.map((page) => (page.underlay?.src ? {...page, underlay: {...page.underlay, src: KEPT}} : page))} : {})})
const withPictures = (document, stored) => {
    const pictures = new Map((stored.sit || []).filter((page) => page.underlay?.src).map((page) => [page.id, page.underlay.src]))
    return {
        ...document,
        ...(document.sit
            ? {
                  sit: document.sit.map((page) => {
                      if (!page.underlay || String(page.underlay.src).startsWith('data:image/')) return page
                      const {src: _src, ...rest} = page.underlay
                      return {...page, underlay: pictures.has(page.id) ? {...rest, src: pictures.get(page.id)} : rest}
                  }),
              }
            : {}),
    }
}
// the quote stays with the user: an assistant does not get it, and cannot change it
const withQuote = ({quote: _quote, ...document}, {quote}) => (quote === undefined ? document : {...document, quote})
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** The circuits that became tested, or whose test changed, between two documents: ids. */
export const newlyTested = (before, after) =>
    Object.entries(after.checks || {})
        .filter(([id, check]) => check?.status === 'tested' && !same(check, before.checks?.[id]) && !(before.checks?.[id]?.status === 'tested' && ['off', 'on', 'known', 'empty', 'date', 'by'].every((key) => same(check[key], before.checks[id][key]))))
        .map(([id]) => id)

/**
 * What a tool gets: the signed-in `user`, and
 *  - `project(id)`: {id, version, document, rows, issues, jobs} of the newest version;
 *  - `change(id, work)`: `work(document, project)` answers the changed document (or {document, ...anything}); answers {version, before, after, ...}.
 * Everything runs without waiting in between, so the symbols and the language that are set for this call hold until it is done.
 */
export const createWork = ({user, projects, symbolsOf, disabledRules = user.disabledRules, language = 'nl', now = Date.now}) => {
    const prepare = () => {
            setLibrary(symbolsOf(user))
            setLanguage(language)
        },
        view = (id, version, document) => {
            const rows = circuitRows(document),
                issues = verify(document, {disabled: disabledRules})
            return {id, version, document, rows, issues, jobs: workList(document, rows, issues)}
        },
        load = (id) => {
            prepare()
            const {document, version} = projects.read(user, id)
            return {version, document: normalizeProject(JSON.parse(document))}
        },
        readable = (read) => {
            try {
                return read()
            } catch (error) {
                throw new Refused(`Plugged cannot read the project with these values (${error.message}): a value has the wrong kind, such as a number or an object where a text belongs. Nothing was changed.`)
            }
        },
        store = (id, version, document) => projects.save(user, id, version, JSON.stringify(embedSymbols(document)), document.name ?? projects.summary(user, id).name)
    return {
        user,
        projects,
        language,
        t,
        today: () => new Date(now()).toLocaleDateString('sv-SE', {timeZone: 'Europe/Brussels'}),
        prepare,
        project(id) {
            const {version, document} = load(id)
            return view(id, version, document)
        },
        change(id, work) {
            const {version, document} = load(id),
                before = view(id, version, document),
                result = work(document, before) || {},
                made = result.document || result
            if (same(made, document)) return {...result, document: undefined, version, changed: false, before, after: before}
            // the symbol of an element that is gone stays on the plan, as a loose one
            const after = keepOrphanSymbols(document, made)
            checkedDocument(JSON.stringify(after))
            // read as the editor reads it before it is stored: what cannot be read again is refused
            const read = readable(() => view(id, version + 1, after))
            return {...result, document: undefined, version: store(id, version, after), changed: true, before, after: read}
        },
        /** The whole document for an assistant, or that of an older version. */
        raw(id, older) {
            const {document, version} = older == null ? projects.read(user, id) : {document: projects.versionDocument(user, id, older), version: older}
            const {quote: _quote, ...read} = JSON.parse(document)
            return {version, document: withoutPictures(read)}
        },
        /**
         * Saves a whole document that was based on `base`. Somebody saved in between: both are put together, unless both changed the same thing in
         * different ways. `confirmed`: the circuits of which the user himself said that they were tested.
         */
        replace(id, base, given, confirmed = []) {
            prepare()
            const newest = projects.read(user, id),
                current = JSON.parse(newest.document)
            // half a document would throw the rest away
            const lost = ['een', 'sit', 'wire', 'footer', 'checks'].filter((part) => current[part] && given[part] == null)
            if (lost.length) throw new Refused(`the document misses ${lost.join(', ')}, which the project has: give the whole document, as get_project gives it`)
            let document = withQuote(withPictures(given, current), current)
            if (base !== newest.version) {
                let from
                try {
                    from = JSON.parse(projects.versionDocument(user, id, base))
                } catch {
                    throw new Refused(`version ${base} is not known any more: read the project again (it is at version ${newest.version} now)`)
                }
                const [was, mine, theirs] = [from, document, current].map(normalizeProject),
                    {project, conflicts} = mergeProjects(was, mine, theirs)
                if (conflicts.length || !isSound(project, mine, theirs))
                    throw new Refused(`somebody saved version ${newest.version} in between and changed the same things: ${conflicts.map(({key}) => key).slice(0, 10).join(', ') || 'the order of the elements'}. Read the project again and make your change on it.`)
                document = project
            }
            const untold = newlyTested(current, document).filter((circuit) => !confirmed.includes(circuit))
            if (untold.length) throw new Refused(`these circuits would count as tested: ${untold.join(', ')}. Only the user can say that. Use record_test with what he told you, or name them in confirmed_tested when he said so himself.`)
            checkedDocument(JSON.stringify(document))
            readable(() => view(id, newest.version + 1, normalizeProject(document)))
            return projects.save(user, id, newest.version, JSON.stringify(embedSymbols(document)), document.name ?? projects.summary(user, id).name)
        },
    }
}
