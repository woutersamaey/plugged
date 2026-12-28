// SPDX-License-Identifier: AGPL-3.0-only
// What the situatieschema shows: the bar above the plan (kinds, one circuit, colours) and the grid that is only there while drawing.
import {test, expect} from './fixtures.js'
import {withCircuit} from './data.js'

const placed = (id, x, y) => ({id: 'i' + id, kind: 'sym', node: id, x, y, r: 0, s: 7})
const plan = () => ({
    ...withCircuit(),
    sit: [
        {id: 's1', name: 'Gelijkvloers', walls: [], items: [placed('S', 60, 60), placed('L', 120, 60)]},
        {id: 's2', name: 'Verdieping', walls: [], items: [placed('L', 60, 60)]},
    ],
})
const open = async (app, backend) => {
    await app.open(backend, plan())
    await app.tab('sit')
}

test('the grid fades in while a wall is drawn and is gone again afterwards', async ({page, app, backend}) => {
    await open(app, backend)
    const grid = page.locator('#sit-gridlines')
    await expect(grid).toHaveCSS('opacity', '0')
    await page.locator('#sit-tool-wall').click()
    const at = await app.sheetPoint(100, 100)
    await page.mouse.move(at.x, at.y)
    await expect(grid).toHaveCSS('opacity', '1')
    await page.keyboard.press('Escape')
    await expect(grid).toHaveCSS('opacity', '0')
})
test('one kind only, then one circuit; both stay on the next floor and are not saved', async ({page, app, backend}) => {
    await open(app, backend)
    await page.locator('#sit-view-light').click()
    await expect(page.locator('#sit-item-iS')).toHaveCount(0)
    await expect(page.locator('#sit-item-iL')).toBeVisible()
    await page.locator('#sit-view-all').click()
    await expect(page.locator('#sit-item-iS')).toBeVisible()
    const circuit = await page.locator('#sit-view-circuit option').evaluateAll((options) => options.at(-1).value)
    await page.locator('#sit-view-circuit').selectOption(circuit)
    await expect(page.locator('.drawingbox .focus-spot')).toHaveCount(2)
    await page.locator('#sit-view-page-1').click()
    await expect(page.locator('#sit-view-circuit')).toHaveValue(circuit)
    await expect(page.locator('.drawingbox .focus-spot')).toHaveCount(1)
    expect(JSON.stringify(await app.save(backend))).not.toContain('"circuit"')
})
test('without colours the plan is black, on the screen and in the project', async ({page, app, backend}) => {
    await open(app, backend)
    const lines = page.locator('#sit-item-iS g[stroke]').first()
    await expect(lines).not.toHaveAttribute('stroke', '#000')
    await page.locator('#sit-view-colours').uncheck()
    await expect(lines).toHaveAttribute('stroke', '#000')
    expect((await app.save(backend)).planStyle).toEqual({colours: false})
})
