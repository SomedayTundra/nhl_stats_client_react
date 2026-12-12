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
// (NHL-113), so the stat and line-type choosers are on the page with their own tooltips
const VIEWPORT = {width: 1920, height: 1080}

// narrow enough that the chart's toolbar folds the stat and line-type choosers into its "More" menu, whose rows carry
// the tooltips there (shown left of the menu), and still wide enough for those tooltips to fit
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
    {path: '/nhl_stats_chart', trigger: '#line-type-select', tip: 'Line Type'},
    {path: '/nhl_stats_chart', trigger: '#stat-select', tip: 'Mousewheel to change the displayed stat', inMenu: true},
    {path: '/nhl_stats_chart', trigger: '#line-type-select', tip: 'Line Type', inMenu: true},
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

// opens the page, and the "More" menu for a chooser that lives in it, so the chooser is on screen
async function openChooser(page: Page, path: string, inMenu: boolean) {
    await page.setViewportSize(inMenu ? MENU_VIEWPORT : VIEWPORT)
    await openPage(page, path)
    if (inMenu) {
        await page.getByRole('button', {name: 'More options'}).click()
        await expect(page.locator('[data-slot="popover-content"]'), 'the "More" menu opened').toBeVisible()
    }
}

requireBackend()

for (const {path, trigger: triggerSelector, tip, inMenu = false} of CHOOSERS) {
    const name = `${path} ${triggerSelector}${inMenu ? ' (in the "More" menu)' : ''}`

    test(`${name}: the tooltip hides while picking with the mouse and doesn't linger after`, async ({page}) => {
        await openChooser(page, path, inMenu)
        const trigger = page.locator(triggerSelector)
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
        await openChooser(page, path, inMenu)
        const trigger = page.locator(triggerSelector)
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
