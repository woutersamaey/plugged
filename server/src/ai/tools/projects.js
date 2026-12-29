// SPDX-License-Identifier: AGPL-3.0-only
// The tools for the projects themselves: the list, making, copying, sharing, the history and the trash, and the whole document.
import {readFileSync} from 'node:fs'
import {newProject} from '../../../../frontend/src/app/projectDocument.js'
import {loadAllLanguages, setLanguage} from '../../../../frontend/src/i18n/translate.js'
import {exportEds, importEds} from '../../../../frontend/src/model/eds.js'
import {RULE_CATALOG, RULE_IDS} from '../../../../frontend/src/model/rules.js'
import {allTypes, symbolName} from '../../../../frontend/src/symbols/symbolLibrary.js'
import {Refused} from '../work.js'
import {filled, PROJECT, READ, text, WRITE} from './circuits.js'

await loadAllLanguages()
const GUIDE = readFileSync(new URL('../guide.md', import.meta.url), 'utf8')
export const TITLE_BLOCK = ['titel', 'straat', 'nr', 'postcode', 'gemeente', 'eigenaar', 'ean', 'tekenaar', 'rev', 'dossier', 'stelsel', 'installatiedatum', 'datum']
const summaryView = (summary, link) => filled({id: summary.id, name: summary.name, updated: summary.updated, mine: summary.mine || undefined, owner: summary.mine ? undefined : summary.owner?.name, shared_with: summary.groups.map((group) => group.name), url: link(summary.id)})
const limited = (value, length) => text(value).replace(/\p{Cc}/gu, ' ').slice(0, length)
const DESTROY = {...WRITE, destructiveHint: true}

export const projectTools = [
    {
        name: 'plugged_guide',
        title: 'How to work in Plugged',
        description: 'Read this first, once per conversation: how Plugged stores a project, how to go through an existing house with the user, circuit by circuit, and how to turn a floor plan into a situatieschema.',
        input: {},
        annotations: READ,
        run: () => GUIDE,
    },
    {
        name: 'list_projects',
        title: 'List projects',
        description: 'The projects of the user (his own and those shared with a group), newest first. trash: the ones he deleted.',
        input: {properties: {trash: {type: 'boolean', default: false}}},
        annotations: READ,
        run({trash}, {user, projects, link}) {
            const list = trash ? projects.trash(user) : projects.summaries(user)
            return {projects: [...list].sort((a, b) => b.updated.localeCompare(a.updated)).map((summary) => summaryView(summary, link))}
        },
    },
    {
        name: 'get_project',
        title: 'Read the whole document',
        description: 'The whole project document (JSON) with its version, or that of an older version (project_history). It is large: for one circuit, the plan or the schema use get_circuit, get_plan or get_schema.',
        input: {properties: {...PROJECT, older_version: {type: 'integer', minimum: 0}}, required: ['project_id']},
        annotations: READ,
        run: ({project_id: id, older_version: older}, work) => work.raw(id, older),
    },
    {
        name: 'save_project',
        title: 'Save the whole document',
        description: 'Saves a whole project document, as read with get_project and changed, for what no other tool can do. version: the one you read; when somebody saved since, both are put together, or it is refused when you changed the same thing. It does not make a circuit tested: name circuits in confirmed_tested only when the user himself said they were tested.',
        input: {properties: {...PROJECT, version: {type: 'integer', minimum: 0}, document: {type: 'object'}, confirmed_tested: {type: 'array', items: {type: 'string'}}}, required: ['project_id', 'version', 'document']},
        annotations: DESTROY,
        run: ({project_id: id, version, document, confirmed_tested: confirmed}, work) => ({version: work.replace(id, version, document, confirmed), url: work.link(id)}),
    },
    {
        name: 'create_project',
        title: 'New project',
        description: 'Makes a new, empty project of the user: a connection with kWh meter, main differential and a board, and an empty plan. title_block: fields such as straat, nr, postcode, gemeente, eigenaar, tekenaar.',
        input: {properties: {name: {type: 'string', minLength: 1, description: 'Name in the project list, e.g. the address'}, language: {type: 'string', enum: ['nl', 'fr', 'en'], default: 'nl'}, title_block: {type: 'object', propertyNames: {enum: TITLE_BLOCK}, additionalProperties: {type: 'string'}}}, required: ['name']},
        annotations: WRITE,
        run({name, language = 'nl', title_block: block = {}}, work) {
            setLanguage(language)
            const document = newProject(),
                clean = limited(name, 200)
            if (!clean) throw new Refused('name: give the project a name')
            const made = work.projects.create(work.user, JSON.stringify({...document, name: clean, footer: {...document.footer, datum: work.today(), ...Object.fromEntries(Object.entries(block).map(([field, value]) => [field, limited(value, 200)]))}}), clean)
            return {...made, url: work.link(made.id)}
        },
    },
    {
        name: 'manage_project',
        title: 'Copy, rename, delete or restore a project',
        description: 'copy: a copy as a new project (name: optional). rename: another name in the list. delete: into the trash, where the user can take it back for some weeks. untrash: out of the trash again. Deleting for good is only for the user himself, in Plugged.',
        input: {properties: {...PROJECT, action: {type: 'string', enum: ['copy', 'rename', 'delete', 'untrash']}, name: {type: 'string'}}, required: ['project_id', 'action']},
        annotations: DESTROY,
        run({project_id: id, action, name}, work) {
            const {user, projects, link} = work
            if (action === 'copy') {
                const made = projects.copy(user, id, limited(name, 200) || null)
                return {...made, url: link(made.id)}
            }
            if (action === 'rename') {
                if (!limited(name, 200)) throw new Refused('name: the new name')
                return {version: work.change(id, (document) => ({...document, name: limited(name, 200)})).version, name: limited(name, 200)}
            }
            // (a number that does not exist is refused by its summary)
            if (action === 'delete') return projects.summary(user, id), projects.remove(user, id), {in_trash: true}
            return summaryView(projects.untrash(user, id), link)
        },
    },
    {
        name: 'project_history',
        title: 'History of a project',
        description: 'The versions of a project, newest first: when each was saved and by whom. restore: saves that version again as the newest one (nothing is lost: the present one stays in the history). Restore only when the user asks for it.',
        input: {properties: {...PROJECT, restore: {type: 'integer', minimum: 0, description: 'The version to go back to'}}, required: ['project_id']},
        annotations: DESTROY,
        run({project_id: id, restore}, {user, projects}) {
            if (restore != null) return {version: projects.restoreVersion(user, id, restore), restored: restore}
            return {versions: projects.history(user, id).slice(0, 100).map(({version, savedAt, savedBy, size}) => ({version, saved_at: savedAt, saved_by: savedBy, size}))}
        },
    },
    {
        name: 'share_project',
        title: 'Share a project',
        description: 'Shares a project with groups the user is in: everybody in them can open and change it. Without groups: which groups there are, and with which it is shared now. groups: the names it is shared with from now on (an empty list: with nobody). public_page: the address behind the QR code on the board, where anybody who has it sees the newest sheets and makes the PDF, without signing in. show: that address; renew: a new one, so the QR codes that are printed already stop working. Only when the user asks for it.',
        input: {properties: {...PROJECT, groups: {type: 'array', items: {type: 'string'}}, public_page: {type: 'string', enum: ['show', 'renew']}}, required: ['project_id']},
        annotations: DESTROY,
        run({project_id: id, groups: names, public_page: page}, {user, projects, groups, base}) {
            if (page) return {public_page: `${base}/?schema=${id}&key=${page === 'renew' ? projects.renewPublicKey(user, id) : projects.publicKey(user, id)}`}
            const possible = groups.shareableBy(user)
            if (!names) return {shared_with: projects.summary(user, id).groups.map((group) => group.name), possible: possible.map((group) => group.name)}
            const chosen = names.map((name) => possible.find((group) => group.name.toLowerCase() === text(name).toLowerCase()) || name),
                unknown = chosen.filter((group) => typeof group === 'string')
            if (unknown.length) throw new Refused(`no such group: ${unknown.join(', ')}. There is: ${possible.map((group) => group.name).join(', ') || 'no group'}`)
            return {shared_with: projects.share(user, id, chosen.map((group) => group.id)).groups.map((group) => group.name)}
        },
    },
    {
        name: 'inspection_rules',
        title: 'The rules of Controleer',
        description: 'The rules that check_project follows, with the article of the AREI behind each. off / on: the ids of rules to stop or start checking. It is a choice of the user for all his projects: only when he asks for it. A rule that is off is not in order, it is only not said any more.',
        input: {properties: {off: {type: 'array', items: {type: 'string', enum: RULE_IDS}}, on: {type: 'array', items: {type: 'string', enum: RULE_IDS}}}},
        annotations: WRITE,
        run({off = [], on = []}, {user, accounts, t}) {
            const now = new Set(user.disabledRules),
                wanted = [...new Set([...now, ...off])].filter((rule) => !on.includes(rule)),
                disabled = new Set(off.length || on.length ? accounts.setPreferences(user.id, {disabledRules: wanted}).disabledRules : now)
            return {rules: RULE_CATALOG.flatMap(({group, rules}) => rules.map(({id, level, article}) => filled({id, group, name: t('ruleSettings.rules.' + id), level, article, off: disabled.has(id)})))}
        },
    },
    {
        name: 'list_symbols',
        title: 'List symbols',
        description: "The symbols of the library (AREI and IEC 60617, and the user's own) with the key to use in the other tools. where: 'plan' (situatieschema), 'one_wire' (eendraadschema) or 'wiring' (bedradingsschema). search: words in the key, name or category. under: what it may hang under in the eendraadschema.",
        input: {properties: {where: {type: 'string', enum: ['plan', 'one_wire', 'wiring'], default: 'plan'}, search: {type: 'string'}}},
        annotations: READ,
        run({where = 'plan', search = ''}) {
            const words = search.toLowerCase().split(/\s+/).filter(Boolean),
                fits = {plan: (type) => type.place, one_wire: (type) => type.een !== false, wiring: (type) => type.wire ?? type.place}[where]
            return {
                symbols: allTypes({})
                    .filter((type) => fits(type) && words.every((word) => (type.k + ' ' + symbolName(type) + ' ' + type.cat).toLowerCase().includes(word)))
                    .map((type) => filled({key: type.k, name: symbolName(type), category: type.cat, own: !type.builtin, under: where === 'one_wire' ? type.parents : undefined})),
            }
        },
    },
    {
        name: 'export_project',
        title: 'Export or import .eds',
        description: 'export: the eendraadschema as an .eds file (eendraadschema.goethals-jacobs.be), as text. import: makes a new project of the text of an .eds file.',
        input: {properties: {action: {type: 'string', enum: ['export', 'import']}, ...PROJECT, eds: {type: 'string'}, name: {type: 'string'}}, required: ['action']},
        annotations: WRITE,
        run({action, project_id: id, eds, name}, work) {
            if (action === 'export') {
                if (id == null) throw new Refused('project_id: which project')
                return {eds: exportEds(work.project(id).document).text}
            }
            if (!eds) throw new Refused('eds: the text of the file')
            let imported
            try {
                imported = importEds(eds)
            } catch {
                throw new Refused('this is not an .eds file that Plugged can read')
            }
            const base = newProject(),
                clean = limited(name, 200) || 'EDS'
            const made = work.projects.create(work.user, JSON.stringify({...base, name: clean, een: imported.een, footer: {...base.footer, ...imported.footer}}), clean)
            return {...made, url: work.link(made.id), circuits: imported.stats.circuits, unknown_elements: imported.stats.unknown}
        },
    },
]
export {limited}
