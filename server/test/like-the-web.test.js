// SPDX-License-Identifier: AGPL-3.0-only
// An assistant can do everything the pages can: a rule of this project. What the pages do is found in the code itself: the addresses of the API, the
// tools on the drawings, and the functions of the model that the pages use. Something new there fails here, until an assistant can do it too, or until
// it is said below why not.
import assert from 'node:assert/strict'
import {readdirSync, readFileSync} from 'node:fs'
import {test} from 'node:test'
import {TOOLS} from '../src/ai/tools/index.js'
import {start} from './helpers.js'

const names = new Set(TOOLS.map((tool) => tool.name)),
    stepsOf = (name) => TOOLS.find((tool) => tool.name === name).input.properties.steps.items.properties.op.enum
/** A name of a tool stands on its own; a reason why an assistant does not do it starts with '-'. */
const checked = (said, what) => {
    assert.ok(said, what + ': an assistant cannot do this. Make a tool for it, or say here why not')
    if (!said.startsWith('- ')) for (const tool of said.split(' ')) assert.ok(names.has(tool), what + ': there is no tool ' + tool)
}

const SIGNING_IN = '- signing in, his password and his account: only the user himself',
    MANAGING = '- managing users and groups: only an administrator himself',
    TEACHING = '- the educational mode of a group: only its owner (the teacher) or an administrator himself',
    CONNECTING = '- how an assistant connects: the user decides that himself',
    // decided by the owner of the project: these parts stay with the user
    SYMBOLS = '- own symbols are drawn by the user himself',
    MONEY = '- quotes, prices, clients, invoices and signing stay with the user (get_project leaves the quote out, save_project keeps it)',
    PUBLIC = '- a page for who is not signed in'
const ROUTES = {
    'GET /api/info': '- about this installation',
    'GET /api/projects': 'list_projects',
    'GET /api/projects/summaries': 'list_projects',
    'GET /api/projects/trash': 'list_projects',
    'DELETE /api/projects/trash/:id': '- deleting for good: only the user himself',
    'POST /api/projects': 'create_project',
    'GET /api/projects/:id': 'get_project',
    'PUT /api/projects/:id': 'save_project',
    'DELETE /api/projects/:id': 'manage_project',
    'POST /api/projects/:id/untrash': 'manage_project',
    'POST /api/projects/:id/copy': 'manage_project',
    'GET /api/projects/:id/qr-key': 'share_project',
    'POST /api/projects/:id/qr-key': 'share_project',
    'GET /api/projects/:id/versions': 'project_history',
    'GET /api/projects/:id/versions/:version': 'get_project',
    'POST /api/projects/:id/versions/:version/restore': 'project_history',
    'POST /api/projects/:id/presence': '- who has the project open: an assistant works on the newest version and is done',
    'DELETE /api/projects/:id/presence': '- who has the project open: an assistant works on the newest version and is done',
    'PUT /api/projects/:id/groups': 'share_project',
    'GET /api/groups': 'share_project',
    'GET /api/groups/owned': TEACHING,
    'PUT /api/groups/:id/educational': TEACHING,
    'GET /api/account/rules': 'inspection_rules',
    'PUT /api/account/rules': 'inspection_rules',
    'GET /api/account/theme': '- how the pages look',
    'PUT /api/account/theme': '- how the pages look',
    'GET /api/account/professional': MONEY,
    'PUT /api/account/professional': MONEY,
    'GET /api/account/export': SIGNING_IN,
    'DELETE /api/account': SIGNING_IN,
    'GET /api/symbols': 'list_symbols',
}
const GROUPS = [
    [/^\w+ \/api\/auth\//, SIGNING_IN],
    [/^\w+ \/api\/admin\/symbols/, SYMBOLS],
    [/^\w+ \/api\/admin\//, MANAGING],
    [/^\w+ \/api\/symbols\//, SYMBOLS],
    [/^\w+ \/api\/(price-lists|customers|invoices|sign-requests)/, MONEY],
    [/^\w+ \/api\/public\//, PUBLIC],
    [/^\w+ (\/api\/ai|\/oauth|\/\.well-known)/, CONNECTING],
]
test('every address of the API has a tool, or a reason', () => {
    const {plugged} = start(),
        routes = [...new Set(plugged.app.routes.filter(({method, path}) => method !== 'ALL' && !path.includes('*')).map(({method, path}) => method + ' ' + (path.length > 1 ? path.replace(/\/$/, '') : path)))]
    assert.ok(routes.length > 60)
    for (const route of routes) checked(ROUTES[route] || GROUPS.find(([pattern]) => pattern.test(route))?.[1], route)
    for (const route of Object.keys(ROUTES)) assert.ok(routes.includes(route), route + ' does not exist any more')
})

test('every tool on the drawings has a step', () => {
    const source = readFileSync(new URL('../../frontend/src/features/situation/SituationSchema.jsx', import.meta.url), 'utf8'),
        list = (name) => [...new RegExp(`const ${name} = \\[(.*)\\]`).exec(source)[1].matchAll(/'(\w+)'/g)].map((match) => match[1])
    const PLAN = {select: 'update', erase: 'delete', wall: 'wall', room: 'room', door: 'door', window: 'window', sym: 'place', link: 'connect', text: 'text', measure: '- the places are numbers: an assistant calculates the distance'},
        // the building on a sheet of the wiring diagram comes from a floor (copy_plan)
        WIRING = {select: 'update', erase: 'delete', wire: 'wire', box: 'frame', wall: 'copy_plan', room: 'copy_plan', door: 'copy_plan', window: 'copy_plan', sym: 'symbol', text: 'text'}
    for (const [tools, steps, op] of [
        [[...list('TOOLS'), ...list('MENU_TOOLS')], PLAN, stepsOf('edit_plan')],
        [list('WIRING_TOOLS'), WIRING, stepsOf('edit_wiring')],
    ])
        for (const tool of tools) assert.ok(steps[tool]?.startsWith('- ') || op.includes(steps[tool]), 'the tool ' + tool + ' has no step for an assistant')
})

const DRAWN = 'how it is drawn: view_sheet gives the picture',
    POINTED = 'where the mouse is: an assistant gives places as numbers',
    SHOWN = 'what is shown on the screen',
    LISTS = 'which choices a list offers: list_symbols and the refusals of the tools say it',
    OPENED = 'an old document is brought up to date when it is opened (normalizeProject)',
    PRICES = 'quotes, prices, clients and invoices stay with the user'
// what the pages use of the model and the server does not, by file: {the reason: the names}. '*' = everything in the file
const NOT_USED = {
    'boardFeeds.js': {'in get_circuit': 'feedOf'},
    'boardLayout.js': {[DRAWN]: 'busPosition detailLines differentialSpecs hasPlacement placementLabel sheetPlan sheetScale pageNumbering isDiffCircuit isDiffGroup', 'no letter that nobody asked for (circuit_letters)': 'nextCircuitLetter'},
    'cabinets.js': {[POINTED]: 'droppedDevice nearestPlace', 'how it is drawn: view_cabinet gives the picture': 'coverBetween fieldsOf', 'in placedDevice': 'firstPlace', [SHOWN]: 'partsOf'},
    'cabinetView.js': {'how it is drawn: view_cabinet gives the picture': 'colourIn groupSpans legendOf', 'get_cabinets says it in words (way, behind)': 'relatedTo'},
    'cables.js': {'in cable_problem': 'largestBreaker'},
    'circuitPoints.js': {'placing by hand, one after the other: add_point and edit_plan do it in one go': '*'},
    'customers.js': {[PRICES]: '*'},
    'differentials.js': {[LISTS]: 'newGroup placeOfCircuit'},
    'dinBoard.js': {[DRAWN]: 'barSpans behindBands boardGeometry deviceRect railGeometry railTeeth isBoardKind', [POINTED]: 'deviceAt feedAt nearestFree railBarAt slotAt spanOf', [SHOWN]: 'usedModules', 'in pageItems.js': 'boardEndPoint contentsOf crossesRow railWireStyle terminalWireStyle'},
    'generateOneWire.js': {[SHOWN]: 'behindSensitive boardsOf isCircuitElement parseMark'},
    'geometry.js': {[DRAWN]: 'itemBox round2 unionBox wallBox formatLength', [POINTED]: 'directionTo hitsInBox parseDimensions parseLength toSheet', 'pageScaleOf does it per page': 'scaleOf', 'draw_floor_plan and edit_pages choose or take a scale': 'suggestScale'},
    'insertion.js': {[LISTS]: 'emptyChoices insertTypes siblingTypes'},
    'installationDate.js': {'title_block takes the text': '*'},
    'invoice.js': {[PRICES]: '*'},
    'labelPlacement.js': {[DRAWN]: '*'},
    'legend.js': {[DRAWN]: '*'},
    'measurements.js': {[DRAWN]: '*'},
    'merge.js': {[SHOWN]: 'same'},
    'pageItems.js': {[DRAWN]: 'shownItems showsLinks sizeOfItem symbolScaleOf'},
    'pageScale.js': {[SHOWN]: 'pageHasDrawing'},
    'pageTitle.js': {[DRAWN]: '*'},
    'planItems.js': {[DRAWN]: '*'},
    'planKinds.js': {[DRAWN]: 'colourOfKind kindOfType'},
    'planPaper.js': {[DRAWN]: 'planForPaper sheetSizeOf svgSheetSize'},
    'planTemplates.js': {[SHOWN]: 'hasDrawing', 'draw_floor_plan takes the best scale': 'scaleForTemplate'},
    'planView.js': {[SHOWN]: '*'},
    'pricing.js': {[PRICES]: '*'},
    'project.js': {[OPENED]: 'migrateSurgeProtection migrateWaterproof', 'in the jobs of get_overview': 'openQuestions', 'edit_schema: update': 'setNodeProperties'},
    'quote.js': {[PRICES]: '*'},
    'rooms.js': {[SHOWN]: 'circuitRoomNames'},
    'rotateDrawing.js': {[SHOWN]: 'hasDrawing'},
    'rules.js': {'in circuitRows and verify': 'isFixedAppliance sensitiveDifferentialsAtOrigin', [SHOWN]: 'summarize'},
    'symbolLinks.js': {[DRAWN]: 'linkPath'},
    'tree.js': {[SHOWN]: 'ancestorIdsOf', 'edit_schema: move': 'indentNode moveNode outdentNode'},
    'ubl.js': {[PRICES]: '*'},
    'wallArc.js': {[DRAWN]: 'isCurved nearestOnWall wallLength wallMiddle wallPath', [POINTED]: 'bendTowards'},
    'wiring.js': {[DRAWN]: 'colourOf dashArray endResolver junctions pathOf splitBehind symbolPins', [POINTED]: 'boxBox boxHitsBox nearestOnSegment pointsBox wireHitsBox', [LISTS]: 'inOneWire'},
    'workList.js': {'get_overview gives them all': 'jobsOf'},
    'workText.js': {[SHOWN]: 'counted'},
}
/** {file of the model: the functions that the sources in these folders import from it}. */
const usedBy = (...folders) => {
    const used = {}
    for (const folder of folders)
        for (const file of readdirSync(new URL(folder, import.meta.url), {recursive: true}).filter((name) => /\.jsx?$/.test(name)))
            for (const [, list, path] of readFileSync(new URL(folder + file, import.meta.url), 'utf8').matchAll(/import\s+(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s+from\s+'([^']*\/model\/[^']+)'/g))
                for (const name of list.split(',').map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean)) (used[path.split('/').at(-1)] ??= new Set()).add(name)
    return used
}
test('every function of the model that the pages use is used for an assistant too, or there is a reason', () => {
    const web = usedBy('../../frontend/src/app/', '../../frontend/src/features/', '../../frontend/src/components/'),
        server = usedBy('../src/ai/'),
        missing = []
    for (const [file, used] of Object.entries(web)) {
        const source = readFileSync(new URL('../../frontend/src/model/' + file, import.meta.url), 'utf8'),
            isFunction = (name) => new RegExp(`export (?:async )?(?:const ${name} = (?:async )?(?:\\(|\\w+ =>)|function ${name}\\b)`).test(source),
            excused = new Set(Object.values(NOT_USED[file] || {}).flatMap((list) => list.split(' ')))
        for (const name of used) if (isFunction(name) && !server[file]?.has(name) && !excused.has(name) && !excused.has('*')) missing.push(file + ' ' + name)
        for (const name of excused) if (name !== '*') assert.ok(used.has(name) && !server[file]?.has(name), `${file} ${name}: no reason needed any more`)
    }
    assert.deepEqual(missing, [], 'an assistant cannot do this yet, and it is not said why')
})
