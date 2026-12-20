import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

// Unit tests (`npm test`): the app's own Vite config (the `@/` alias, the local shared-package checkouts, the React
// plugin) plus a browser-like DOM from jsdom. They run on CI, so they mustn't need the backend or a real Clerk
// account; the Playwright tests in e2e/ are the ones that drive the real pages.
export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
    },
  })
)
