// SPDX-License-Identifier: AGPL-3.0-only
// The situatieschema with a finger, on a phone and on a tablet: a tap draws one thing and then selects again, nothing is drawn on top of something, one finger
// moves the map, and what is selected is dragged. And the back button: every screen and every window is a step back.
import {test, expect} from './fixtures.js'
import {withCircuit} from './data.js'

const wall = (id, x1, y1, x2, y2) => ({id, x1, y1, x2, y2})
const plan = () => ({
    ...withCircuit(),
    sit: [
        {
            id: 's1',
            name: 'Plattegrond 1',
            walls: [wall('w1', 40, 40, 160, 40), wall('w2', 160, 40, 160, 120), wall('w3', 160, 120, 40, 120), wall('w4', 40, 120, 40, 40)],
            items: [
                {id: 'lamp', kind: 'sym', type: 'lichtpunt', x: 100, y: 80, r: 0, s: 7},
                {id: 'knop', kind: 'sym', type: 'drukknop', x: 140, y: 100, r: 0, s: 7},
            ],
        },
    ],
})
const fingers = async (page) => {
    const cdp = await page.context().newCDPSession(page)
    const send = (type, points) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points.map((p, id) => ({x: p.x, y: p.y, id}))})
    return async (from, to, steps = 12) => {
        await send('touchStart', from)
        for (let i = 1; i <= steps; i++) {
            await send('touchMove', from.map((a, n) => ({x: a.x + ((to[n].x - a.x) * i) / steps, y: a.y + ((to[n].y - a.y) * i) / steps})))
            await page.waitForTimeout(16)
        }
        // held still for a moment: no glide
        await page.waitForTimeout(120)
        await send('touchEnd', [])
        await page.waitForTimeout(450)
    }
}

for (const [name, width, height] of [
    ['phone', 390, 760],
    ['tablet upright', 820, 1100],
    ['tablet on its side', 1180, 760],
])
    test.describe(name, () => {
        test.use({viewport: {width, height}, hasTouch: true, isMobile: true, deviceScaleFactor: 2})
        const narrow = width <= 900

        test('one tap draws one thing; a second tap selects it; a finger moves the map or what is selected', async ({page, app, backend}) => {
            const move = await fingers(page)
            await app.open(backend, plan())
            await page.locator('#tab-sit').tap()
            if (narrow) await page.locator('#sit-edit-toggle').tap()
            const items = async () => (await app.save(backend)).sit[0].items
            // a place on the sheet that is on the screen: scrolled to when it is not
            const at = async (x, y) => {
                const pane = page.locator('.main .zoomscroll').first()
                await pane.evaluate((element, [fx, fy]) => {
                    element.scrollLeft = fx * element.scrollWidth - element.clientWidth / 2
                    element.scrollTop = fy * element.scrollHeight - element.clientHeight / 2
                }, [x / 297, y / 210])
                return app.sheetPoint(x, y)
            }
            const tap = async (x, y) => {
                const p = await at(x, y)
                await page.touchscreen.tap(p.x, p.y)
                await page.waitForTimeout(400)
            }
            const choose = async (type) => {
                // (what is selected has the place of the buttons under the drawing)
                if (await page.locator('#finger-stop').isVisible()) await page.locator('#finger-stop').tap()
                await page.locator(narrow ? '#sit-mobile-palette' : '#sit-panel-left').tap()
                await page.locator('#sit-palette-' + type + ', #comp-' + type).first().tap()
            }
            await choose('lichtpunt')
            await expect(page.locator('#finger-bar')).toContainText('Tik waar dit komt')
            await tap(70, 100)
            // it is selected, and the tool is put away: the next taps draw nothing
            await expect(page.locator('#sit-tool-select')).toHaveAttribute('aria-pressed', 'true')
            expect(await items()).toHaveLength(3)
            await tap(70, 100)
            await tap(72, 101)
            expect(await items()).toHaveLength(3)
            // another one, on purpose; on top of the lamp that is there it is not drawn, that one is selected
            await page.locator('#finger-again').tap()
            await tap(100, 81)
            expect(await items()).toHaveLength(3)
            await expect(page.locator('#finger-bar')).toBeVisible()
            // a socket near a wall goes against it, with its line to the wall
            await choose('stopcontact')
            await tap(100, 44)
            const socket = (await items()).find((item) => item.type === 'stopcontact')
            expect(socket.r).toBe(90)
            expect(socket.y).toBeGreaterThan(40.8)
            expect(socket.y).toBeLessThan(48)
            // selected: a finger drags it. Not selected: the finger moves the map, whatever is under it
            await tap(140, 100)
            const from = await app.sheetPoint(140, 100)
            await move([from], [{x: from.x - 60, y: from.y}])
            const button = (await items()).find((item) => item.id === 'knop')
            expect(button.x).toBeLessThan(135)
            expect(button.y).toBe(100)
            await page.locator('#finger-stop').tap()
            await page.locator('#sit-zoom-in').tap()
            await page.locator('#sit-zoom-in').tap()
            const lamp = await at(100, 80),
                pane = page.locator('.main .zoomscroll').first(),
                before = await pane.evaluate((element) => element.scrollLeft)
            await move([lamp], [{x: lamp.x - 70, y: lamp.y}])
            expect(await pane.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before + 50)
            expect((await items()).find((item) => item.id === 'lamp')).toMatchObject({x: 100, y: 80})
            // two fingers: any zoom, not only the steps of the buttons
            const middle = await at(100, 80)
            await move([{x: middle.x - 40, y: middle.y}, {x: middle.x + 40, y: middle.y}], [{x: middle.x - 64, y: middle.y}, {x: middle.x + 64, y: middle.y}])
            const zoom = parseInt(await page.locator('#sit-zoom-reset').textContent())
            expect(zoom).toBeGreaterThan(230)
            expect(await items()).toHaveLength(4)
        })

        test('what is placed at the bottom of the screen does not stay under the bar', async ({page, app, backend}) => {
            await app.open(backend, plan())
            await app.tab('sit')
            if (narrow) await page.locator('#sit-edit-toggle').tap()
            await page.locator(narrow ? '#sit-mobile-palette' : '#sit-panel-left').tap()
            await page.locator('#sit-palette-lichtpunt, #comp-lichtpunt').first().tap()
            const bar = page.locator('#finger-bar'),
                sheet = await page.locator('.main svg.sheet').first().boundingBox(),
                x = sheet.x + sheet.width * 0.4,
                y = Math.min((await bar.boundingBox()).y, sheet.y + sheet.height * 0.8) - 14
            await page.touchscreen.tap(x, y)
            await expect(page.locator('#finger-delete')).toBeVisible()
            const placed = (await app.save(backend)).sit[0].items.at(-1)
            expect(placed.type).toBe('lichtpunt')
            // (without app.sheetPoint: that scrolls to it)
            const onScreen = () => page.locator('.main svg.sheet').first().evaluate((svg, at) => Object.assign(svg.createSVGPoint(), at).matrixTransform(svg.getScreenCTM()).y, {x: placed.x, y: placed.y})
            await expect.poll(onScreen).toBeLessThan((await bar.boundingBox()).y - 8)
            expect(await onScreen()).toBeGreaterThan(sheet.y)
        })

        test('the eendraadschema: a finger moves it, two fingers zoom the drawing and not the page, a tap still selects', async ({page, app, backend}) => {
            const move = await fingers(page)
            await app.open(backend, plan())
            await page.locator('#tab-een').tap()
            const pane = page.locator('#eds-sheet-1 .zoomscroll')
            const box = await pane.boundingBox(),
                [x, y] = [box.x + box.width / 2, box.y + Math.min(box.height, height - box.y - 80) / 2]
            await move([{x: x - 30, y}, {x: x + 30, y}], [{x: x - 90, y}, {x: x + 90, y}])
            expect(parseInt(await page.locator('#eds-zoom-1-reset').textContent())).toBeGreaterThan(250)
            expect(await page.evaluate(() => visualViewport.scale)).toBe(1)
            const before = await pane.evaluate((element) => element.scrollLeft)
            await move([{x, y}], [{x: x - 80, y}])
            expect(await pane.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before + 50)
        })

        test('back: the window closes, then the screen before; a reload stays where it was', async ({page, app, backend}) => {
            await app.open(backend, plan())
            await page.locator('#tab-circuits').tap()
            await page.locator('#tab-een').tap()
            await page.locator('#tab-inspect').tap()
            await page.locator('#btn-more').tap()
            await page.locator('#btn-footer').tap()
            const dialog = page.locator('#footer-dialog')
            await expect(dialog).toBeVisible()
            // the dialog is no wider than the screen, and no field is small enough to make an iPhone zoom in
            const box = await dialog.boundingBox()
            expect(box.x).toBeGreaterThanOrEqual(0)
            expect(box.x + box.width).toBeLessThanOrEqual(width)
            expect(await dialog.locator('input').first().evaluate((field) => parseFloat(getComputedStyle(field).fontSize))).toBeGreaterThanOrEqual(16)
            await page.goBack()
            await expect(dialog).toHaveCount(0)
            await expect(page.locator('#tab-inspect')).toHaveAttribute('aria-current', 'page')
            await page.goBack()
            await expect(page.locator('#tab-een')).toHaveAttribute('aria-current', 'page')
            await page.goBack()
            await expect(page.locator('#tab-circuits')).toHaveAttribute('aria-current', 'page')
            await page.goForward()
            await expect(page.locator('#tab-een')).toHaveAttribute('aria-current', 'page')
            // closed with its own button: back does not open it again, and is one step
            await page.locator('#btn-more').tap()
            await page.locator('#btn-footer').tap()
            await page.locator('#footer-close').tap()
            await expect(dialog).toHaveCount(0)
            await page.waitForTimeout(200)
            await page.goBack()
            await expect(page.locator('#tab-circuits')).toHaveAttribute('aria-current', 'page')
            await page.goForward()
            await expect(page.locator('#tab-een')).toHaveAttribute('aria-current', 'page')
        })
    })
