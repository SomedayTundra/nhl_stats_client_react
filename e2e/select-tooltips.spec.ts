import {expect, type Locator, type Page, test} from '@playwright/test'

import {openPage, requireBackend} from './support/backend'

// NHL-121: the "Mousewheel to ..." tooltip on a chooser (a <Select> with a tooltip on it) has to get out of the way
// while its list is open, and must not be left behind once a choice is made: the season chooser's tooltip used to
// stay on screen after a pick, because the list's pointer and focus events reached the tooltip's trigger (React
// bubbles events through portals), and closing the list handed focus back to the trigger, which reopened it.
// useSelectTooltip (src/lib/useSelectTooltip.ts) holds the fix; these tests drive each chooser that uses it.
//
// Needs the backend running (see playwright.config.ts): the season chooser's list comes from it.

// wide enough that the chart's toolbar keeps every control inline rather than folding some into its "More" menu
// (NHL-113), so the stat chooser is on the page with its own tooltip
const VIEWPORT = {width: 1920, height: 1080}

// narrow enough that the chart's toolbar folds the stat chooser into its "More" menu (where the line-type chooser
// always lives, NHL-124), whose rows carry the tooltips there (shown left of the menu), and still wide enough for
// those tooltips to fit
const MENU_VIEWPORT = {width: 900, height: 1080}

// somewhere on every page with no tooltip of its own, to move the pointer off a chooser
const AWAY = {x: 2, y: 700}

// the tooltips open with no delay, and their close animation is shorter than this; a tooltip that is going to (re)open
// has done so by the time this has passed, so "still hidden after this" means it isn't coming
const SETTLE_MS = 400

const CHOOSERS = [
    {path: '/nhl_standings', trigger: '#season-select', tip: 'Mousewheel to browse through time'},
    {path: '/nhl_stats_chart', trigger: '#season-select', tip: 'Mousewheel to browse through time'},
    {path: '/nhl_stats_chart', trigger: '#stat-select', tip: 'Mousewheel to change the displayed stat'},
    {path: '/nhl_stats_chart', trigger: '#stat-select', tip: 'Mousewheel to change the displayed stat', inMenu: true},
    {path: '/nhl_stats_chart', trigger: '#line-type-select', tip: 'Line Type', inMenu: true},
    {path: '/nhl_stats_chart', trigger: '#stat-select', tip: 'Mousewheel to change the displayed stat', inContextMenu: true},
    {path: '/nhl_stats_chart', trigger: '#line-type-select', tip: 'Line Type', inContextMenu: true},
    {path: '/nhl_playoffs', trigger: '#season-select', tip: 'Mousewheel to browse through time'},
    {path: '/league_shape_quiz', trigger: '#quiz-season', tip: 'Mousewheel to browse through time'},
]

// which choice to pick: far enough down the list that it isn't the selected one or under the trigger
const CHOICE_INDEX = 3

async function hover(page: Page, target: Locator) {
    const box = await target.boundingBox()
    if (box === null) {
        throw new Error('nothing to hover: the element has no box')
    }
    // in steps, so the page sees the pointer travel and gets its enter/leave events the way a real mouse gives them
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {steps: 10})
}

async function moveAway(page: Page) {
    await page.mouse.move(AWAY.x, AWAY.y, {steps: 10})
}

// a tooltip that shouldn't be there: give it time to appear before deciding it didn't. Soft checks (the ones made
// while the list is open) let the test go on to the pick, so one run reports every step that misbehaves.
async function expectStaysHidden(tooltip: Locator, why: string, {soft = false} = {}) {
    await tooltip.page().waitForTimeout(SETTLE_MS)
    await (soft ? expect.soft(tooltip, why) : expect(tooltip, why)).toBeHidden()
}

// opens the page, and the "More" menu or the chart's right-click menu (NHL-133) for a chooser that lives in one, so
// the chooser is on screen; returns the chooser's trigger
async function openChooser(page: Page, path: string, triggerSelector: string, inMenu: boolean, inContextMenu: boolean): Promise<Locator> {
    await page.setViewportSize(inMenu ? MENU_VIEWPORT : VIEWPORT)
    await openPage(page, path)
    if (inMenu) {
        await page.getByRole('button', {name: 'More options'}).click()
        await expect(page.locator('[data-slot="popover-content"]'), 'the "More" menu opened').toBeVisible()
    }
    if (inContextMenu) {
        // the middle of the chart's card, so the menu opens with room left of it for its rows' tooltips
        const card = await page.locator('[data-slot="card"]').boundingBox()
        if (card === null) {
            throw new Error('no chart to right-click')
        }
        await page.mouse.click(card.x + card.width / 2, card.y + card.height / 3, {button: 'right'})
        // by CSS, not role: an open select hides everything outside its list from the accessibility tree
        const menu = page.locator('[data-slot="popover-content"][aria-label="Chart options"]')
        await expect(menu, 'the right-click menu opened').toBeVisible()
        // the toolbar shows a stat chooser of its own at this width
        return menu.locator(triggerSelector)
    }
    return page.locator(triggerSelector)
}

requireBackend()

for (const {path, trigger: triggerSelector, tip, inMenu = false, inContextMenu = false} of CHOOSERS) {
    const name = `${path} ${triggerSelector}${inMenu ? ' (in the "More" menu)' : ''}${inContextMenu ? ' (in the right-click menu)' : ''}`

    test(`${name}: the tooltip hides while picking with the mouse and doesn't linger after`, async ({page}) => {
        const trigger = await openChooser(page, path, triggerSelector, inMenu, inContextMenu)
        const tooltip = page.locator('[data-slot="tooltip-content"]').filter({hasText: tip})
        const options = page.getByRole('option')

        await hover(page, trigger)
        await expect(tooltip, 'hovering the chooser shows its tooltip').toBeVisible()

        await page.mouse.down()
        await page.mouse.up()
        const choice = options.nth(CHOICE_INDEX)
        await expect(choice).toBeVisible()
        await expect.soft(tooltip, 'opening the list hides the tooltip').toBeHidden()

        await hover(page, choice)
        await expectStaysHidden(tooltip, 'moving over the list leaves the tooltip hidden', {soft: true})

        const label = ((await choice.textContent()) ?? '').trim()
        await page.mouse.down()
        await page.mouse.up()
        await expect(page.getByRole('listbox')).toHaveCount(0)
        await expect(trigger, 'the pick took').toHaveText(label)

        await moveAway(page)
        await expectStaysHidden(tooltip, 'the tooltip is not left behind after picking')

        // and it still works afterwards
        await hover(page, trigger)
        await expect(tooltip, 'hovering again shows the tooltip again').toBeVisible()
        await moveAway(page)
        await expect(tooltip, 'leaving hides it again').toBeHidden()
    })

    test(`${name}: the tooltip doesn't linger after picking with the keyboard`, async ({page}) => {
        const trigger = await openChooser(page, path, triggerSelector, inMenu, inContextMenu)
        const tooltip = page.locator('[data-slot="tooltip-content"]').filter({hasText: tip})
        const options = page.getByRole('option')

        await moveAway(page)
        await trigger.focus()
        await page.keyboard.press('Enter')
        await expect(options.nth(CHOICE_INDEX)).toBeVisible()
        await expect.soft(tooltip, 'the tooltip is hidden while the list is open').toBeHidden()

        const before = ((await trigger.textContent()) ?? '').trim()
        // the list takes keys only once it has focused an item (its highlighted one); a key pressed before that is
        // lost, and so is a pick made before the highlight has moved
        const highlighted = page.locator('[role="option"][data-highlighted]')
        await expect(highlighted).toHaveCount(1)
        const startingAt = ((await highlighted.textContent()) ?? '').trim()
        await page.keyboard.press('ArrowDown')
        await expect(highlighted).not.toHaveText(startingAt)
        await page.keyboard.press('Enter')
        await expect(page.getByRole('listbox')).toHaveCount(0)
        await expect(trigger, 'the pick took').not.toHaveText(before)

        await expectStaysHidden(tooltip, 'the tooltip is not left behind after picking')
    })
}
