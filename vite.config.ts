import { defineConfig, type Alias } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { somedaytundraTheme } from '@somedaytundra/theme/vite'
import fs from 'node:fs'
import path from 'node:path'

// This project's folder, with a Windows drive letter always uppercase. Vite's root otherwise comes
// from process.cwd(), which keeps whatever case the launching shell used (some hand vite `c:\...`),
// while modules reached through the aliases below carry __dirname's `C:\...`. With the two
// disagreeing, import.meta.glob('/patch-notes/*.md') in PatchNotes.tsx resolved to
// `../../../../../../c:/...` and the module failed to load. Setting root from here keeps both in step.
const PROJECT_ROOT = path.resolve(__dirname).replace(/^[a-z]:/, (drive) => drive.toUpperCase())

// The dev server uses a sibling checkout of the SomedayTundra theme, when there is one, so theme
// edits show up without tagging a release; builds (and `ST_THEME_SOURCE=github npm run dev`) use
// the tagged GitHub release in package.json. Keep these in step with the package's `exports`.
const LOCAL_THEME = path.resolve(PROJECT_ROOT, '../somedaytundra_theme')
const LOCAL_THEME_ALIASES: Alias[] = [
  { find: /^@somedaytundra\/theme$/, replacement: `${LOCAL_THEME}/dist/index.js` },
  { find: /^@somedaytundra\/theme\/clerk$/, replacement: `${LOCAL_THEME}/dist/clerk.js` },
  { find: /^@somedaytundra\/theme\/theme\.css$/, replacement: `${LOCAL_THEME}/css/theme.css` }
]

// The same for the shared patch notes page, from a sibling checkout of @somedaytundra/patch-notes
// (`ST_PATCH_NOTES_SOURCE=github npm run dev` uses the release). Keep these in step with its `exports`.
const LOCAL_PATCH_NOTES = path.resolve(PROJECT_ROOT, '../somedaytundra_patch_notes')
const LOCAL_PATCH_NOTES_ALIASES: Alias[] = [
  { find: /^@somedaytundra\/patch-notes$/, replacement: `${LOCAL_PATCH_NOTES}/dist/index.js` },
  { find: /^@somedaytundra\/patch-notes\/patch-notes\.css$/, replacement: `${LOCAL_PATCH_NOTES}/css/patch-notes.css` }
]

// And for the shared Jira page, from a sibling checkout of @somedaytundra/jira (`ST_JIRA_SOURCE=github npm run dev`
// uses the release). Keep these in step with its `exports`.
const LOCAL_JIRA = path.resolve(PROJECT_ROOT, '../somedaytundra_jira')
const LOCAL_JIRA_ALIASES: Alias[] = [
  { find: /^@somedaytundra\/jira$/, replacement: `${LOCAL_JIRA}/dist/index.js` },
  { find: /^@somedaytundra\/jira\/jira\.css$/, replacement: `${LOCAL_JIRA}/css/jira.css` }
]

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const useLocalTheme =
    command === 'serve' &&
    process.env.ST_THEME_SOURCE !== 'github' &&
    fs.existsSync(path.join(LOCAL_THEME, 'dist/index.js'))
  if (useLocalTheme) console.log(`  using the local theme at ${LOCAL_THEME}`)
  const useLocalPatchNotes =
    command === 'serve' &&
    process.env.ST_PATCH_NOTES_SOURCE !== 'github' &&
    fs.existsSync(path.join(LOCAL_PATCH_NOTES, 'dist/index.js'))
  if (useLocalPatchNotes) console.log(`  using the local patch notes at ${LOCAL_PATCH_NOTES}`)
  const useLocalJira =
    command === 'serve' &&
    process.env.ST_JIRA_SOURCE !== 'github' &&
    fs.existsSync(path.join(LOCAL_JIRA, 'dist/index.js'))
  if (useLocalJira) console.log(`  using the local Jira page at ${LOCAL_JIRA}`)

  return {
    root: PROJECT_ROOT,
    plugins: [
      react({
        babel: {
          plugins: [['babel-plugin-react-compiler', {}]]
        }
      }),
      tailwindcss(),
      // applies the saved theme to <html> before first paint
      somedaytundraTheme()
    ],
    server: {
      port: 5173,
      strictPort: true
    },
    resolve: {
      alias: [
        { find: '@', replacement: path.resolve(PROJECT_ROOT, 'src') },
        ...(useLocalTheme ? LOCAL_THEME_ALIASES : []),
        ...(useLocalPatchNotes ? LOCAL_PATCH_NOTES_ALIASES : []),
        ...(useLocalJira ? LOCAL_JIRA_ALIASES : [])
      ],
      // the local package checkouts have their own dev copies of these; one shared copy keeps React's
      // hooks, Clerk's context and the Jira page's React Query client working across them
      dedupe: ['react', 'react-dom', '@clerk/react', '@tanstack/react-query']
    },
    build: {
      outDir: 'dist',
      // ship source maps for non-production builds only; keep them out of the deployed bundle
      sourcemap: mode !== 'production'
    }
  }
})
