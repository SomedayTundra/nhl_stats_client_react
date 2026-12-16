import {expect, type Locator, type Page, test} from '@playwright/test'

import {openPage, requireBackend} from './support/backend'

// NHL-125: only the control a tooltip belongs to keeps it up. Moving the pointer off that control closes the tooltip
// at once, even when the pointer goes onto the tooltip itself: Radix's default ("hoverable content") kept a tooltip
// open while the pointer was over it or crossing the gap to it, which TooltipProvider (src/components/ui/tooltip.tsx)
// now turns off for every tooltip in the app. This drives every tooltip trigger on screen on each page.
//
// Needs the backend running (see playwright.config.ts).

// wide enough that the chart's toolbar keeps every control inline rather than folding some into its "More" menu
const VIEWPORT = {width: 1920, height: 1080}

const PAGES = ['/nhl_standings', '/nhl_stats_chart', '/nhl_playoffs', '/league_shape_quiz', '/jira']

// somewhere on every page with no tooltip of its own, to move the pointer off a trigger
const AWAY = {x: 2, y: 700}

const tooltips = (page: Page) => page.locator('[data-slot="tooltip-content"]')

async function center(target: Locator) {
    const box = await target.boundingBox()
    if (box === null) {
        throw new Error('the element has no box')
    }
    return {x: box.x + box.width / 2, y: box.y + box.height / 2}
}

requireBackend()

for (const path of PAGES) {
    test(`${path}: moving off a tooltip's control onto the tooltip closes it`, async ({page}) => {
        // the chart's toolbar alone has a dozen or so tooltips, each hovered in turn
        test.setTimeout(120_000)
        await page.setViewportSize(VIEWPORT)
        await openPage(page, path)

        const triggers = page.locator('[data-slot="tooltip-trigger"]')
        const count = await triggers.count()
        let checked = 0
        for (let i = 0; i < count; i++) {
            const trigger = triggers.nth(i)
            if (!(await trigger.isVisible())) {
                continue
            }
            await page.mouse.move(AWAY.x, AWAY.y, {steps: 5})
            await expect(tooltips(page)).toHaveCount(0)

            const {x, y} = await center(trigger)
            // in steps, so the page sees the pointer travel and gets its enter/leave events the way a real mouse gives them
            await page.mouse.move(x, y, {steps: 10})
            const tooltip = tooltips(page)
            try {
                await expect(tooltip).toHaveCount(1, {timeout: 1000})
            } catch {
                // a trigger whose tooltip is off for now (a disabled control, say) has nothing to check
                continue
            }
            // Radix repeats the text in a visually hidden role="tooltip" copy; read that one, so it's there once
            const label = ((await page.getByRole('tooltip').textContent()) ?? '').trim()

            const onTip = await center(tooltip)
            await page.mouse.move(onTip.x, onTip.y, {steps: 10})
            await expect(tooltip, `"${label}" closes once the pointer leaves its control for the tooltip`).toHaveCount(0)
            checked++
        }
        expect(checked, `${path} has at least one tooltip to check`).toBeGreaterThan(0)
    })
}
