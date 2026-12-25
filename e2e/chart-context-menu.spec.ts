import {expect, type Locator, type Page, test} from '@playwright/test'

import {openPage, requireBackend} from './support/backend'

// NHL-133: right-clicking anywhere on the chart (the plot, its axes, the sidebar) opens a menu at the pointer with
// every row the toolbar's "More" menu holds in its narrowest layout, whatever the toolbar shows inline. The two menus
// never stay open together.
//
// Needs the backend running (see playwright.config.ts): the chart draws its axes only once it has data.

// wide enough that the toolbar shows every control it can inline, so its "More" menu is at its shortest
const VIEWPORT = {width: 1920, height: 1080}
// narrow enough for the toolbar's narrowest layout, where everything has folded into the "More" menu
const NARROW_VIEWPORT = {width: 700, height: 1080}

// a few teams, so there are lines and axes to right-click
const TEAMS = ['TOR', 'MTL', 'BOS', 'EDM']

const MENU_ROWS = ['Stat', 'Values', 'Line type', 'Game days only', 'Show dots', 'League average', 'Logo size', 'Sidebar shows', 'Animation (ms)']

const contextMenu = (page: Page) => page.getByRole('dialog', {name: 'Chart options'})
const moreMenu = (page: Page) => page.locator('[data-slot="popover-content"]:not([aria-label="Chart options"])')
const rowLabels = (menu: Locator) => menu.locator('span.font-medium').allTextContents()

async function openChart(page: Page, viewport = VIEWPORT) {
    await page.addInitScript((teams) => localStorage.setItem('nhlStats.selectedTeams', JSON.stringify(teams)), TEAMS)
    await page.setViewportSize(viewport)
    await openPage(page, '/nhl_stats_chart')
    await expect(page.locator('.recharts-line').first()).toBeVisible()
}

// right-clicks a point inside an element's box, given as fractions of its width and height
async function rightClick(page: Page, target: Locator, fx: number, fy: number) {
    const box = await target.boundingBox()
    if (box === null) {
        throw new Error('nothing to right-click: the element has no box')
    }
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy, {button: 'right'})
}

requireBackend()

test('the "More" menu at its narrowest holds the rows the right-click menu shows', async ({page}) => {
    await openChart(page, NARROW_VIEWPORT)
    await page.getByRole('button', {name: 'More options'}).click()
    await expect(moreMenu(page)).toBeVisible()
    expect(await rowLabels(moreMenu(page))).toEqual(MENU_ROWS)
})

test('right-clicking the plot, the y-axis or the sidebar opens the menu there, with every row', async ({page}) => {
    await openChart(page)
    const card = page.locator('[data-slot="card"]')
    const plot = page.locator('.recharts-surface').first()
    const yAxis = page.locator('.recharts-yAxis').first()
    const sidebar = page.getByText('Points', {exact: true}).last()

    for (const [where, target, fx, fy] of [
        ['plot', plot, 0.5, 0.4],
        ['y-axis', yAxis, 0.5, 0.5],
        ['sidebar', sidebar, 0.5, 0.5],
        ['card corner', card, 0.99, 0.99],
    ] as const) {
        await rightClick(page, target, fx, fy)
        const menu = contextMenu(page)
        await expect(menu, `right-clicking the ${where} opens the menu`).toBeVisible()
        expect(await rowLabels(menu), `the menu from the ${where} holds every row`).toEqual(MENU_ROWS)

        const box = (await menu.boundingBox())!
        expect(box.x + box.width, `the menu from the ${where} fits the window`).toBeLessThanOrEqual(VIEWPORT.width)
        expect(box.y + box.height, `the menu from the ${where} fits the window`).toBeLessThanOrEqual(VIEWPORT.height)

        await page.keyboard.press('Escape')
        await expect(menu).toHaveCount(0)
    }
})

test('a control in the right-click menu changes the chart, and the menu stays open', async ({page}) => {
    await openChart(page)
    await rightClick(page, page.locator('.recharts-surface').first(), 0.5, 0.4)
    const menu = contextMenu(page)
    const logoSize = menu.getByText(/^\d+px$/)
    const before = await logoSize.textContent()
    await menu.getByRole('button', {name: 'Smaller logos'}).click()
    await expect(logoSize).not.toHaveText(before!)
    await expect(menu).toBeVisible()
})

test('the right-click menu and the "More" menu close each other', async ({page}) => {
    await openChart(page)
    const plot = page.locator('.recharts-surface').first()

    await page.getByRole('button', {name: 'More options'}).click()
    await expect(moreMenu(page)).toBeVisible()
    await rightClick(page, plot, 0.3, 0.3)
    await expect(contextMenu(page)).toBeVisible()
    await expect(moreMenu(page), 'right-clicking the chart closes the "More" menu').toHaveCount(0)

    // the line-type control was mounted in both menus for a moment; the one left still answers the wheel
    const lineType = contextMenu(page).locator('#line-type-select')
    const before = ((await lineType.textContent()) ?? '').trim()
    await lineType.hover()
    await page.mouse.wheel(0, 100)
    await expect(lineType).not.toHaveText(before)

    await page.getByRole('button', {name: 'More options'}).click()
    await expect(moreMenu(page)).toBeVisible()
    await expect(contextMenu(page), 'opening the "More" menu closes the right-click menu').toHaveCount(0)
})
