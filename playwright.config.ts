import {defineConfig, devices} from '@playwright/test'

// Browser tests (e2e/). They load the real pages from the Vite dev server, which reads its data from
// the FastAPI backend, so that backend has to be running too (python main.py in
// nhl_stats_server_fastapi, or VITE_API_BASE_URL pointed at one). A dev server already on 5173 is
// reused; otherwise one is started for the run.
export default defineConfig({
    testDir: 'e2e',
    fullyParallel: true,
    // every test loads a page full of data from the one local backend, and with Playwright's default (half the CPU
    // cores: 10 on a 20-core machine) it falls far enough behind that pages never finish loading. 5 was still fine.
    workers: 4,
    forbidOnly: !!process.env.CI,
    reporter: 'list',
    use: {
        baseURL: 'http://localhost:5173',
        trace: 'retain-on-failure',
    },
    projects: [
        {name: 'chromium', use: {...devices['Desktop Chrome']}},
    ],
    webServer: {
        command: 'npm run dev',
        url: 'http://localhost:5173',
        reuseExistingServer: true,
    },
})
