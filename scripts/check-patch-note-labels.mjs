// Checks that every file the client repo tracks earns at least one patch-note label, so the patch-notes draft can
// tell which Jira components a commit touched. Fails listing any file nothing claims: give it a home in
// src/lib/patchNoteLabels.json (a new page's top-level component goes in that page's `roots`; a file the import graph
// can't reach goes in some label's `paths`). Run from the client repo root: `npm run check:patch-note-labels`,
// or with --list to print every file's labels. Also fails on any published-note bullet or row of pills that joins
// several labels in one pill (`CHART + SERVER`) instead of giving each its own (`CHART` `SERVER`).

import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync} from 'node:fs'
import {LABELS, labelsForFile, leadingLabels, orderLabels} from './patch-note-labels.mjs'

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

// Every component gets its own pill: a bullet or row starting with `CHART + SERVER` must be written `CHART` `SERVER`.
const combined = execFileSync('git', ['ls-files', 'patch-notes'], {encoding: 'utf8'}).trim().split('\n')
    .filter(file => file.endsWith('.md'))
    .flatMap(file => readFileSync(file, 'utf8').split(/\r?\n/)
        .map((line, i) => ({line, at: `${file}:${i + 1}`}))
        // ticket pills come first, so skip them to reach the labels
        .map(({line, at}) => ({line, at, pills: (line.startsWith('- ') ? line.slice(2) : line)
            .replace(/^(?:(\*\*|\*|)\[[A-Z]+-\d+]\1\s*)+/, '')}))
        .filter(({pills}) => pills.startsWith('`') && leadingLabels(pills).combined))
if (combined.length > 0) {
    problems.push(
        'These lines join several labels in one pill. Give each name its own backticks (`CHART` `SERVER`):',
        ...combined.map(({line, at}) => `  ${at}: ${line.slice(0, 60)}`),
    )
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
