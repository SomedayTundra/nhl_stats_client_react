// Checks that every file the client repo tracks earns at least one patch-note label, so the patch-notes draft can
// tell which Jira components a commit touched. Fails listing any file nothing claims: give it a home in
// src/lib/patchNoteLabels.json (a new page's top-level component goes in that page's `roots`; a file the import graph
// can't reach goes in some label's `paths`). Run from the client repo root: `npm run check:patch-note-labels`,
// or with --list to print every file's labels.

import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {LABELS, labelsForFile, orderLabels} from './patch-note-labels.mjs'

const files = execFileSync('git', ['ls-files'], {encoding: 'utf8'}).trim().split('\n')
    // the published notes themselves are never summarized into notes
    .filter(file => !/^patch-notes\/\d{4}-\d{2}-\d{2}\.md$/.test(file))

const problems = []
for (const label of LABELS) {
    for (const root of label.roots ?? []) {
        if (!existsSync(root)) problems.push(`${label.name} lists a root that doesn't exist: ${root}`)
    }
}

const unclaimed = []
for (const file of files) {
    const labels = orderLabels(labelsForFile(file))
    if (labels.length === 0) unclaimed.push(file)
    if (process.argv.includes('--list')) console.log(`${file}\t${labels.join(' + ') || '(none)'}`)
}

if (unclaimed.length > 0) {
    problems.push(
        'These files earn no patch-note label. Add a new page\'s top-level component to its label\'s `roots` in '
        + 'src/lib/patchNoteLabels.json, or a file no page imports to some label\'s `paths`:',
        ...unclaimed.map(file => `  ${file}`),
    )
}
if (problems.length > 0) {
    console.error(problems.join('\n'))
    process.exit(1)
}
console.log(`all ${files.length} tracked files earn a patch-note label`)
