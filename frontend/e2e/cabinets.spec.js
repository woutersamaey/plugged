// SPDX-License-Identifier: AGPL-3.0-only
// The page Kasten in a real browser: making a board and filling it, dragging a device with the mouse and with a finger, and the PDF for in its door.
import {test, expect} from './fixtures.js'
import {node, project} from './data.js'

const house = (cabinets) =>
    project({
        name: 'Woning',
        een: [
            {
                id: 'e1',
                name: 'Kast garage',
                tree: [
                    node('A', 'aansluiting', [
                        node('B', 'bord', [
                            node('K1', 'kring', [node('R1', 'relais', [node('L1', 'lichtpunt', [], {label: 'eettafel'})], {label: 'VR1 A'})], {label: '', p: {tekst: 'Relais', amp: 16, curve: 'C', polen: 2}}),
                            node('K2', 'kring', [node('O', 'oven', [], {label: 'oven'})], {label: '', p: {tekst: 'Oven', amp: 20, curve: 'C', polen: 2}}),
                        ]),
                    ]),
                ],
            },
        ],
        ...(cabinets ? {cabinets} : {}),
    })
const board = () => [
    {
        id: 'c1',
        name: 'Kast garage',
        rows: 2,
        fields: [12, 12],
        sheets: ['e1'],
        devices: [
            {id: 'mcb', kind: 'mcb', row: 0, mod: 0, w: 2, node: 'K1'},
            {id: 'mod', kind: 'module', type: 'VMB4RYLD', name: 'VR1', row: 1, mod: 0, w: 4, outputs: [{id: 'a', code: 'A', node: 'R1'}, {id: 'b', code: 'B'}, {id: 'c', code: 'C'}, {id: 'd', code: 'D'}]},
        ],
    },
]
const onRail = (page, id) => page.locator(`#cabinet-front [data-device="${id}"]`)
/** The middle of a module on a row, on the screen. */
const slot = (page, row, mod) =>
    page.locator('#cabinet-front').evaluate(
        (svg, [r, m]) => {
            const {a, d, e, f} = svg.getScreenCTM(),
                rail = svg.querySelector(`[data-row="${r}"] rect`).getBBox()
            return {x: e + a * (24 + (m + 0.5) * 20), y: f + d * (rail.y + rail.height / 2)}
        },
        [row, mod],
    )
const deviceIn = (saved, id) => saved.cabinets[0].devices.find((device) => device.id === id)

test('a board from the list, filled from the schema, with a device dragged to its place', async ({page, app, backend}) => {
    await app.open(backend, house())
    await app.tab('cabinets')
    await page.locator('#cabinet-first').click()
    await page.locator('#cabinet-name').fill('Kast garage')
    await page.locator('#cabinet-model').selectOption('abb-ca24r')
    await page.locator('#cabinet-setup [data-sheet="e1"]').check()
    await page.locator('#cabinet-save').click()
    for (const id of ['K1', 'K2']) {
        await page.locator(`#cabinet-unplaced [data-element="${id}"]`).click()
        await page.locator('#device-close').click()
    }
    const saved = await app.save(backend),
        [first, second] = saved.cabinets[0].devices
    expect(saved.cabinets[0]).toMatchObject({name: 'Kast garage', model: 'abb-ca24r', rows: 3, fields: [12, 12], sheets: ['e1']})
    expect([first.node, second.node]).toEqual(['K1', 'K2'])
    const from = await onRail(page, second.id).boundingBox(),
        to = await slot(page, 1, 10)
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, {steps: 8})
    await page.mouse.up()
    expect(deviceIn(await app.save(backend), second.id)).toMatchObject({row: 1})
    // and a click on a free place asks what goes there
    await page.locator('#cabinet-legend').scrollIntoViewIfNeeded()
    const free = await slot(page, 2, 4)
    await page.mouse.click(free.x, free.y)
    await page.locator('#add-device [data-type="VMB4RYLD"]').click()
    await page.locator('#output-1-target').selectOption('R1')
    expect((await app.save(backend)).cabinets[0].devices.at(-1)).toMatchObject({type: 'VMB4RYLD', row: 2, mod: 4, outputs: [{node: 'R1'}, {}, {}, {}]})
})

test('from a lamp to its breaker, and a PDF of the board', async ({page, app, backend}) => {
    await app.open(backend, house(board()))
    await app.tab('cabinets')
    await page.locator('#cabinets-search').fill('eettafel')
    await page.locator('#cabinet-hits .hit').first().click()
    await expect(page.locator('#device-panel h2')).toHaveText('VR1 A')
    await page.locator('#device-way .linklike').first().click()
    await expect(page.locator('#device-panel h2')).toHaveText('Relais')
    await page.locator('#device-to-circuit').click()
    await expect(page.locator('#circuit-in-board .cabinet-strip')).toBeVisible()
    await page.locator('#circuit-to-cabinet').click()
    await expect(page.locator('#device-panel h2')).toHaveText('Relais')
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#cabinet-pdf').click()])
    expect(file.suggestedFilename()).toBe('Kast garage.pdf')
})

for (const [name, width, height] of [
    ['phone', 390, 760],
    ['tablet upright', 820, 1100],
    ['tablet on its side', 1180, 760],
])
    test.describe(name, () => {
        test.use({viewport: {width, height}, hasTouch: true, isMobile: true, deviceScaleFactor: 2})
        test('a finger looks things up, scrolls over the board, and drags while editing', async ({page, app, backend}) => {
            const cdp = await page.context().newCDPSession(page),
                drag = async (from, to) => {
                    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [from]})
                    for (let step = 1; step <= 10; step++) {
                        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: from.x + ((to.x - from.x) * step) / 10, y: from.y + ((to.y - from.y) * step) / 10}]})
                        await page.waitForTimeout(16)
                    }
                    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []})
                    await page.waitForTimeout(300)
                },
                narrow = width <= 900
            await app.open(backend, house(board()))
            await page.locator('#tab-cabinets').tap()
            // on a small screen a tap on the whole board first goes to that part of it
            if (width < 640) {
                await onRail(page, 'mod').tap()
                await expect(page.locator('#cabinet-part-1')).toHaveAttribute('aria-pressed', 'true')
            }
            await onRail(page, 'mod').locator('[data-output="a"]').tap()
            await expect(page.locator('#device-panel h2')).toHaveText('VR1 A')
            if (narrow) await page.locator('#device-panel-close').tap()
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
            await page.locator('#cabinets-edit').tap()
            await onRail(page, 'mcb').scrollIntoViewIfNeeded()
            await page.locator('#cabinet-front').evaluate((svg) => scrollBy(0, svg.getBoundingClientRect().top - 130))
            await drag(await slot(page, 0, 0.5), await slot(page, 1, 8.5))
            expect(deviceIn(await app.save(backend), 'mcb')).toMatchObject({row: 1, mod: 8})
            // the board stays in sight for the next one
            if (narrow) await expect(page.locator('#device-panel')).toHaveCount(0)
        })
    })
