import {expect, type Page, test} from '@playwright/test'

// Helpers for e2e tests whose pages read their data from the FastAPI backend (see playwright.config.ts).

export const API_BASE_URL = process.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api'

// Fails a spec's tests up front, with a clear message, when the backend isn't running. Call it at a spec's top level.
export function requireBackend() {
    test.beforeAll(async () => {
        try {
            await fetch(API_BASE_URL)
        } catch {
            throw new Error(`these tests need the backend running at ${API_BASE_URL} (or set VITE_API_BASE_URL)`)
        }
    })
}

// how long the page must go without a backend request before its data counts as loaded. Longer than useTeamInfo's 4s
// poll for a season whose teams the server is still farming, so a page waiting on those never looks settled between
// two polls.
const API_QUIET_MS = 5000

// Opens the page and waits for its data: a chooser opened while the page is still loading shows placeholder choices
// (or none - the season list is empty until the season lookup answers). Only requests to the backend count, not the
// whole network (Playwright's 'networkidle'), which Vite's and Clerk's long-lived connections can keep from ever
// settling.
export async function openPage(page: Page, path: string) {
    let inFlight = 0
    let lastActivity = Date.now()
    const isApi = (url: string) => url.startsWith(API_BASE_URL)
    page.on('request', (request) => {
        if (isApi(request.url())) {
            inFlight++
            lastActivity = Date.now()
        }
    })
    const settle = (url: string) => {
        if (isApi(url)) {
            inFlight--
            lastActivity = Date.now()
        }
    }
    page.on('requestfinished', (request) => settle(request.url()))
    page.on('requestfailed', (request) => settle(request.url()))

    await page.goto(path)
    await expect.poll(() => inFlight === 0 && Date.now() - lastActivity >= API_QUIET_MS, {
        message: `${path} never stopped calling the backend`,
        timeout: 60_000,
    }).toBe(true)
    // controls that size themselves from hidden text re-measure when the webfont arrives; settle after it has
    await page.evaluate(() => document.fonts.ready)
}
