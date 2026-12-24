import {expect, type Locator, type Page, test} from '@playwright/test'

import {openPage, requireBackend} from './support/backend'

// NHL-76: every chooser (a <Select> built on src/components/ui/select.tsx) must be wide enough to show
// whichever of its choices is selected, in full. NHL-75 was the line type chooser cutting off
// "monotone": the trigger is sized from a hidden "sizer" span, and its padding didn't match the
// trigger's, so the longest choice came out a few pixels short.
//
// For every chooser on each page this test selects each of its choices in turn, then measures, in the
// browser, whether the selected text fits inside the trigger's value slot and the chevron still sits
// inside the trigger. It finds the choosers by their data-slot, so a new one on one of these pages is
// covered without touching this file (the expected count below will just need bumping).
//
// Some of the chart's choosers live only in its menus: the line type chooser is always in the "More"
// menu (NHL-124), the stat chooser joins it there at narrow widths (NHL-113), and the right-click menu
// carries both (NHL-133). Those entries open their menu first and count only the choosers inside it.
//
// Needs the backend running (see playwright.config.ts): the season list and the quiz's team counts
// come from it.

// wide enough that the chart's toolbar keeps every control it can inline rather than folding some into
// its "More" menu (NHL-113)
const VIEWPORT = {width: 1920, height: 1080}

// narrow enough that the chart's toolbar folds the stat chooser into its "More" menu
const MENU_VIEWPORT = {width: 900, height: 1080}

// text and layout boxes are fractional; this only forgives rounding, not a clipped glyph
const TOLERANCE_PX = 0.1

type Menu = 'more' | 'context'

const PAGES: {path: string, choosers: number, menu?: Menu, viewport?: {width: number, height: number}}[] = [
    {path: '/nhl_standings', choosers: 1},
    {path: '/nhl_stats_chart', choosers: 2},
    {path: '/nhl_stats_chart', choosers: 1, menu: 'more'},
    {path: '/nhl_stats_chart', choosers: 2, menu: 'more', viewport: MENU_VIEWPORT},
    {path: '/nhl_stats_chart', choosers: 2, menu: 'context'},
    {path: '/nhl_playoffs', choosers: 1},
    {path: '/league_shape_quiz', choosers: 2},
]

// the open menu, found by CSS rather than role: an open select hides everything outside its list from
// the accessibility tree
function menuLocator(page: Page, menu: Menu): Locator {
    return menu === 'more'
        ? page.locator('[data-slot="popover-content"]:not([aria-label="Chart options"])')
        : page.locator('[data-slot="popover-content"][aria-label="Chart options"]')
}

// opens the menu unless it's already open (picking a choice may or may not close it)
async function ensureMenuOpen(page: Page, menu: Menu): Promise<Locator> {
    const scope = menuLocator(page, menu)
    if (await scope.isVisible()) {
        return scope
    }
    if (menu === 'more') {
        await page.getByRole('button', {name: 'More options'}).click()
    } else {
        // the middle of the chart's card, so the menu has room to open down and right of the pointer
        const card = await page.locator('[data-slot="card"]').boundingBox()
        if (card === null) {
            throw new Error('no chart to right-click')
        }
        await page.mouse.click(card.x + card.width / 2, card.y + card.height / 3, {button: 'right'})
    }
    await expect(scope, `the ${menu === 'more' ? '"More"' : 'right-click'} menu opened`).toBeVisible()
    return scope
}

type ChooserFit = {
    // what the trigger is showing
    text: string
    // how far the selected text runs past the right edge of the value slot that clips it (> 0 is cut off)
    textOverflowPx: number
    // how far the chevron runs past the trigger's right padding (> 0 means it was pushed out)
    chevronOverflowPx: number
}

// runs in the page: the value slot is a flex child of the trigger with overflow hidden, so a label
// too long for the trigger is clipped there rather than overflowing the trigger. Measuring the text
// itself (a Range over it) against that slot catches even a partly clipped last letter, which
// scrollWidth, rounded to whole pixels, can miss.
function measureFit(trigger: HTMLElement): ChooserFit {
    const value = trigger.querySelector<HTMLElement>('[data-slot="select-value"]')
    const chevron = trigger.querySelector<SVGElement>(':scope > svg')
    if (value === null || chevron === null) {
        throw new Error('chooser trigger is missing its value slot or chevron')
    }
    const range = document.createRange()
    range.selectNodeContents(value)
    const textBox = range.getBoundingClientRect()
    const valueBox = value.getBoundingClientRect()
    const triggerBox = trigger.getBoundingClientRect()
    const triggerPaddingRight = parseFloat(getComputedStyle(trigger).paddingRight)
    return {
        text: (value.textContent ?? '').trim(),
        textOverflowPx: textBox.right - valueBox.right,
        chevronOverflowPx: chevron.getBoundingClientRect().right - (triggerBox.right - triggerPaddingRight),
    }
}

async function chooserName(trigger: Locator, index: number): Promise<string> {
    const id = await trigger.getAttribute('id')
    return id ? `#${id}` : `chooser ${index + 1}`
}

requireBackend()

for (const {path, choosers, menu, viewport = VIEWPORT} of PAGES) {
    const where = `${path}${menu === 'more' ? ` "More" menu at ${viewport.width}px` : ''}${menu === 'context' ? ' right-click menu' : ''}`

    test(`every chooser on ${where} shows each of its choices in full`, async ({page}) => {
        // the season chooser has a choice for every season since 1942-43, each selected in turn
        test.setTimeout(180_000)
        await page.setViewportSize(viewport)
        await openPage(page, path)

        // the page, or the menu holding these choosers, opened afresh whenever a pick closed it
        const scope = async (): Promise<Locator | Page> => menu === undefined ? page : ensureMenuOpen(page, menu)
        const triggers = async () => (await scope()).locator('[data-slot="select-trigger"]')
        await expect(await triggers()).toHaveCount(choosers)

        for (let t = 0; t < choosers; t++) {
            const name = await chooserName((await triggers()).nth(t), t)
            const listbox = page.getByRole('listbox')

            // counted on the first opening (not opened and dismissed beforehand: Escape goes to the
            // trigger's tooltip, the topmost layer, and leaves the list open)
            let choiceCount = 1
            for (let i = 0; i < choiceCount; i++) {
                const trigger = (await triggers()).nth(t)
                await trigger.click()
                const choices = page.getByRole('option')
                if (i === 0) {
                    await expect(choices.first()).toBeVisible()
                    choiceCount = await choices.count()
                }
                const choice = choices.nth(i)
                const label = ((await choice.textContent()) ?? '').trim()
                await choice.click()
                await expect(listbox).toHaveCount(0)

                // measured where it was picked: a menu the pick closed reopens with the chooser in it
                const fit = await (await triggers()).nth(t).evaluate(measureFit)
                const what = `${where} ${name}, "${label}" selected`
                // a selection that didn't take would make the measurements below about some other choice
                expect(fit.text, `${what}: the trigger shows something else`).toBe(label)
                expect.soft(fit.textOverflowPx, `${what}: the text is cut off`).toBeLessThanOrEqual(TOLERANCE_PX)
                expect.soft(fit.chevronOverflowPx, `${what}: the chevron is pushed out`).toBeLessThanOrEqual(TOLERANCE_PX)
            }
        }
    })
}
