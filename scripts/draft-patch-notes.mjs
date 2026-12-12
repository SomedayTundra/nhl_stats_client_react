// Drafts user-facing patch notes from commits that landed on main since the last published notes,
// for .github/workflows/patch-notes-draft.yml. Run from the client repo root.
//
// Published notes are patch-notes/YYYY-MM-DD.md files on main, at most one per day. Each one's
// frontmatter carries clientToSha/serverToSha: the last commit of each repo it covers. The next
// draft starts there. A draft made on a day that already has published notes edits that day's
// file rather than starting a second one, so the page shows one card per day.
//
// Each day's draft lives on its own patch-notes/draft-YYYY-MM-DD branch, with its own PR, updated
// in place for the rest of that day. A draft left unmerged doesn't absorb later days' changes:
// the next day's commits start a new file on a new branch, and its cursors pick up where the
// newest open draft's leave off, so the two never cover the same commits. If today's branch
// already holds a draft, it was probably hand-edited, so this script never rewrites its text.
// It only merges in notes for commits newer than the draft's own cursors and moves the cursors on.
// The same goes for a published file being added to: new bullets land under the matching
// heading, and existing text is left as written.
//
// Env: CLAUDE_CODE_OAUTH_TOKEN (required in CI; from `claude setup-token`, so runs bill to the Claude
//      subscription rather than the API), SERVER_DIR (server repo checkout, default ../nhl_stats_server_fastapi),
//      DRAFT_REMOTE (default origin), PATCH_NOTES_TZ (the zone "today" is taken in, default
//      America/Chicago), PATCH_NOTES_MODEL (default sonnet),
//      GITHUB_OUTPUT (set by Actions; receives changed=true|false, plus file, branch, and date).

import {execFileSync} from 'node:child_process'
import {appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {CATCH_ALL_LABEL, formatLabel, labelsForClientCommit, isPillRow, leadingLabels, pillsFor, SERVER_LABEL, tidyPills} from './patch-note-labels.mjs'

const NOTES_DIR = 'patch-notes'
const SERVER_DIR = process.env.SERVER_DIR ?? '../nhl_stats_server_fastapi'
const DRAFT_REMOTE = process.env.DRAFT_REMOTE ?? 'origin'
const DRAFT_BRANCH_PREFIX = 'patch-notes/draft-'
// en-CA formats dates as YYYY-MM-DD. Taken in the developer's zone rather than UTC so an evening
// commit isn't filed under tomorrow.
const TIME_ZONE = process.env.PATCH_NOTES_TZ ?? 'America/Chicago'
const MODEL = process.env.PATCH_NOTES_MODEL ?? 'sonnet'
const NOTE_FILE = /^\d{4}-\d{2}-\d{2}\.md$/
const SECTION_ORDER = ['new', 'improved', 'fixed', 'misc']

const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim()

function setOutput(name, value) {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
    console.log(`${name}=${value}`)
}

// Minimal frontmatter: `key: value` lines between leading `---` fences.
function parseNote(text) {
    const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
    if (!match) return {meta: {}, body: text}
    const meta = Object.fromEntries(match[1].split(/\r?\n/)
        .map(line => line.match(/^(\w+):\s*(.*)$/))
        .filter(Boolean)
        .map(([, key, value]) => [key, value.replace(/^["']|["']$/g, '')]))
    return {meta, body: match[2]}
}

const formatNote = (meta, body) =>
    `---\n${Object.entries(meta).map(([key, value]) => `${key}: ${value}`).join('\n')}\n---\n\n${body.trim()}\n`

// Newest published note on main (the working tree is main's checkout).
function latestPublished() {
    const names = readdirSync(NOTES_DIR).filter(name => NOTE_FILE.test(name)).sort()
    if (names.length === 0) throw new Error(`no published notes in ${NOTES_DIR}/ to take cursors from`)
    const name = names.at(-1)
    return {name, ...parseNote(readFileSync(path.join(NOTES_DIR, name), 'utf8'))}
}

// The note a draft branch adds or changes, or null if it's no longer a draft. Only files the
// branch itself changed since it forked from main count: a draft can sit open for days, and main
// changing some other note in the meantime mustn't make that note look like the draft. A file that
// main already has verbatim was merged (rebase and squash merges leave the branch looking
// unmerged to git).
function draftOn(ref) {
    try {
        git('.', 'merge-base', '--is-ancestor', ref, 'HEAD')
        return null
    } catch {
        // not merged yet, so whatever it changes is still a draft
    }
    const paths = git('.', 'diff', '--name-only', `HEAD...${ref}`, '--', NOTES_DIR).split('\n')
    for (const name of paths.map(p => path.posix.basename(p)).filter(n => NOTE_FILE.test(n))) {
        const text = git('.', 'show', `${ref}:${NOTES_DIR}/${name}`)
        const local = path.join(NOTES_DIR, name)
        if (!existsSync(local) || readFileSync(local, 'utf8').trim() !== text.trim()) {
            return {name, ref, ...parseNote(text)}
        }
    }
    return null
}

// A draft that edits a note main already has (a day with published notes) carries its own copy of that note's
// text. Main can change the note afterwards (a label fixed by hand), and the next run writes the draft's copy back
// out, so without this the PR would quietly undo main's edit. The draft's text is main's note as of the draft's
// clientToSha cursor (main's HEAD the last time the draft was written) plus its own changes, so that version is the
// base of a three-way merge of the body: lines only main changed since take main's version, lines only the draft
// changed (hand edits in the PR) keep the draft's, and where both changed the same lines the draft's version wins,
// with a warning in the log. (The branch's fork point won't do as the base: each run rebuilds the branch on top of
// main's latest commit.)
function withMainEdits(draft) {
    const local = path.join(NOTES_DIR, draft.name)
    if (!existsSync(local) || !draft.meta.clientToSha) return draft
    const mainBody = parseNote(readFileSync(local, 'utf8')).body
    let baseBody = ''
    try {
        baseBody = parseNote(git('.', 'show', `${draft.meta.clientToSha}:${NOTES_DIR}/${draft.name}`)).body
    } catch {
        // main had no such note at the draft's cursor; everything main has is new to the draft
    }
    if (mainBody.trim() === baseBody.trim()) return draft

    // git merge-file calls changes to neighboring lines a conflict, and the draft's new bullets usually land right
    // next to a line main fixed. A separator after every line keeps such changes apart, so only edits to the same
    // line conflict; it's taken back out after.
    const SEPARATOR = '\u0001'
    const spread = body => `${body.trim().split(/\r?\n/).map(line => `${line}\n${SEPARATOR}`).join('\n')}\n`
    const dir = mkdtempSync(path.join(tmpdir(), 'patch-notes-merge-'))
    const files = {draft: draft.body, base: baseBody, main: mainBody}
    for (const [key, body] of Object.entries(files)) writeFileSync(path.join(dir, key), spread(body))
    let merged
    try {
        merged = git(dir, 'merge-file', '-p', 'draft', 'base', 'main')
    } catch {
        // exit status is the number of conflicts; resolve them in the draft's favor
        console.warn(`${draft.name}: main and the draft both changed the same lines; keeping the draft's version of those`)
        merged = git(dir, 'merge-file', '-p', '--ours', 'draft', 'base', 'main')
    }
    return {...draft, body: merged.split('\n').filter(line => line !== SEPARATOR).join('\n')}
}

// Every open draft, one per day, oldest first.
function openDrafts() {
    const refs = git('.', 'for-each-ref', '--format=%(refname:short)', `refs/remotes/${DRAFT_REMOTE}/${DRAFT_BRANCH_PREFIX}*`)
    return refs.split('\n').filter(Boolean).map(draftOn).filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name))
}

// Splits a note body into the text before the first `## ` heading and its sections, in order.
function parseSections(body) {
    const sections = []
    let preamble = ''
    for (const line of body.trim().split(/\r?\n/)) {
        const heading = line.match(/^##\s+(.*?)\s*$/)
        if (heading) sections.push({heading: heading[1], lines: []})
        else if (sections.length) sections.at(-1).lines.push(line)
        else preamble += `${line}\n`
    }
    return {preamble: preamble.trim(), sections}
}

// Adds `added`'s bullets under the matching headings of `existing`, which is kept verbatim. A
// heading `existing` lacks is inserted in New, Improved, Fixed, Misc order.
function mergeNotes(existing, added) {
    const base = parseSections(existing)
    const extra = parseSections(added)
    const key = heading => heading.toLowerCase()
    const rank = heading => {
        const index = SECTION_ORDER.indexOf(key(heading))
        return index === -1 ? SECTION_ORDER.length : index
    }
    for (const section of extra.sections) {
        const match = base.sections.find(s => key(s.heading) === key(section.heading))
        if (match) {
            match.lines = [...match.lines.join('\n').trimEnd().split('\n'), ...section.lines.join('\n').trim().split('\n')]
        } else {
            const at = base.sections.findIndex(s => rank(s.heading) > rank(section.heading))
            base.sections.splice(at === -1 ? base.sections.length : at, 0, section)
        }
    }
    const preamble = [base.preamble, extra.preamble].filter(Boolean).join('\n\n')
    return [preamble, ...base.sections.map(s => `## ${s.heading}\n\n${s.lines.join('\n').trim()}`)]
        .filter(Boolean).join('\n\n')
}

// Non-merge commits after `since`, oldest first, with duplicate subjects collapsed (this history
// has several commits cherry-picked onto main under a second SHA). Client commits that only touch
// patch-notes/ are left out so a merged draft is never summarized into the next one. Each one is
// {sha, text: 'date message', files: [paths it touched]}.
function commitsSince(cwd, since, excludeNotes) {
    const args = ['log', '--no-merges', '--reverse', '--name-only', '--format=%x1e%H%x1f%as %s%n%b%x1f', `${since}..HEAD`]
    if (excludeNotes) args.push('--', '.', `:!${NOTES_DIR}`)
    const seen = new Set()
    return git(cwd, ...args).split('\x1e').filter(entry => entry.trim()).flatMap(entry => {
        const [sha, message, fileList] = entry.split('\x1f')
        const text = message.trim()
        const subject = text.split('\n')[0].slice(11)
        if (seen.has(subject)) return []
        seen.add(subject)
        return [{sha: sha.trim(), text, files: fileList.split('\n').map(file => file.trim()).filter(Boolean)}]
    })
}

// A client commit's labels, from the files it touched (see patch-note-labels.mjs). A commit that changed which
// @somedaytundra/theme release package.json pins is a THEME change too.
function clientCommitLabels(commit) {
    const themeBump = commit.files.includes('package.json')
        && /^[-+].*somedaytundra_theme/m.test(git('.', 'show', '--format=', '-U0', commit.sha, '--', 'package.json'))
    return labelsForClientCommit(commit.files, {themeBump})
}

function summarize(clientCommits, serverCommits, voiceExample) {
    const style = existsSync(path.join(NOTES_DIR, 'STYLE.md'))
        ? readFileSync(path.join(NOTES_DIR, 'STYLE.md'), 'utf8') : ''
    const system = [
        'You write patch notes for NHL Stats, a web app for browsing NHL standings tables, standings',
        'charts, playoff brackets, and a "league shape" quiz. The audience is people who use the',
        'app, as well as fellow developers who would be interested in behind-the-curtain info.',
        '',
        'Turn the commit messages you are given into Markdown patch notes. Your job is sorting and',
        'formatting, not editing: keep the author\'s own words. Copy each change\'s text exactly as',
        'the commit message has it, without correcting spelling, grammar, punctuation, or',
        'capitalization, and without rephrasing, shortening, or expanding it.',
        '- Use only these second-level headings, in this order, and omit any with nothing under them:',
        '  "## New", "## Improved", "## Fixed", "## Misc".',
        '- One bullet per change. A commit message that lists several changes separated by " * "',
        '  gives one bullet for each.',
        '- New, Improved, and Fixed are for user-visible changes.',
        '- Misc is the catch-all for everything else: changes users cannot see, such as CI, build',
        '  tooling, dependency bumps, refactors, renames, lint and type fixes, internal docs, and',
        '  deployment plumbing. Every commit belongs under some heading; none are left out.',
        '- When a server change and a client change describe the same feature, they share one',
        '  bullet, holding both texts as written.',
        '- Each commit you are given has an id in braces: {C1}, {C2}, ... for client commits and {S1},',
        '  {S2}, ... for server commits. Start every bullet with the ids of every commit its text comes',
        '  from, in braces and separated by spaces, followed by a space: "- {C2} The table now ..." or',
        '  "- {C3 S1} ...". Write nothing else before the text: the ids are replaced with labels later.',
        '- A change whose text starts with component names in backticks, such as `quiz` or',
        '  `server` `jira`, keeps them as written, right after the commit ids: "- {C2} `quiz` The ...".',
        '- Keep Jira ticket ids, written as [NHL-55] right after the commit ids. Drop "no Jira" in any',
        '  capitalization, with or without square brackets: [no JIRA], no Jira, [No Jira], etc.',
        '- The published notes group their bullets under lines of labels such as `CHART` `SERVER` [NHL-5].',
        '  Don\'t write those lines: they are built later from the ids that start each bullet.',
        '- Output only the Markdown. No title, no frontmatter, no preamble.',
        style && `\nHouse style, which overrides the above where they disagree:\n${style}`,
        voiceExample && `\nThe most recently published notes, as an example of the format (take the wording from the commits, not from these):\n${voiceExample}`,
    ].filter(Boolean).join('\n')

    const list = (label, prefix, commits) => commits.length
        ? `${label} commits (id, date, then message):\n${commits.map((c, i) => `- {${prefix}${i + 1}} ${c.text.replace(/\n+/g, ' ')}`).join('\n')}`
        : ''
    // Claude Code in print mode, as a plain completion: no tools, one turn, and run from a temp dir
    // so it doesn't pick up this repo's CLAUDE.md as context.
    const output = execFileSync('claude', [
        '-p',
        '--model', MODEL,
        '--system-prompt', system,
        '--tools', '',
        '--max-turns', '1',
        '--output-format', 'json',
    ], {
        cwd: tmpdir(),
        input: [list('Client (web app)', 'C', clientCommits), list('Server (API and data)', 'S', serverCommits)]
            .filter(Boolean).join('\n\n'),
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
    })
    const response = JSON.parse(output)
    if (response.is_error || response.subtype !== 'success') {
        throw new Error(`claude failed (${response.subtype}): ${response.result ?? 'no result'}`)
    }
    // A row of pills copied from the example notes would label the bullets after it with whatever it says, so drop
    // any: the rows are built from the commits' labels (see tidyPills).
    const text = response.result.trim().split('\n').filter(line => !isPillRow(line)).join('\n')
    return labelBullets(text, clientCommits, serverCommits)
}

// The label the author wrote at the start of a change: one or more backticked spans of known label names, in any
// case, such as `quiz`, `server` `jira` or `QUIZ + JIRA`. It overrides the labels the commit's files would give.
// Returns the label as one pill per name (uppercased; orderPills sorts them later) and the text after it, or null
// when there is none.
function authorLabel(bullet) {
    const {names, rest} = leadingLabels(bullet, {anyCase: true})
    return names.length > 0 ? {label: pillsFor([...new Set(names)]), rest} : null
}

const COMMIT_IDS = /^\{([CS]\d+(?:[\s,]+[CS]\d+)*)}\s*/

// The model starts each bullet with the ids of the commits it draws on ({C2 S1}); those become the bullet's label:
// every label its client commits' files earn, plus SERVER for any server commit. A bullet without usable ids gets
// MISC (client commits only) or SERVER (server only), and is left for hand-labeling when both repos have commits.
// A label the author wrote at the start of the change (see authorLabel) wins over all of that.
function labelBullets(text, clientCommits, serverCommits) {
    const labelsOf = {}
    clientCommits.forEach((commit, i) => { labelsOf[`C${i + 1}`] = clientCommitLabels(commit) })
    serverCommits.forEach((_, i) => { labelsOf[`S${i + 1}`] = [SERVER_LABEL] })
    const fallback = clientCommits.length === 0 ? SERVER_LABEL : serverCommits.length === 0 ? CATCH_ALL_LABEL : null

    return text.replace(/^- (.*)$/gm, (line, bullet) => {
        const ids = bullet.match(COMMIT_IDS)
        if (ids) bullet = bullet.slice(ids[0].length)
        const own = authorLabel(bullet)
        if (own) return `- ${own.label} ${own.rest}`
        if (ids) {
            const labels = ids[1].split(/[\s,]+/).flatMap(id => labelsOf[id] ?? [])
            if (labels.length > 0) return `- ${formatLabel(labels)} ${bullet}`
        }
        if (!fallback) return `- ${bullet}`
        return `- \`${fallback}\` ${bullet}`
    })
}

const today = new Intl.DateTimeFormat('en-CA', {timeZone: TIME_ZONE}).format(new Date())
const published = latestPublished()
const drafts = openDrafts()
// Only today's draft is added to. An older one stays as it is, waiting to be merged.
const todaysDraft = drafts.find(d => d.name === `${today}.md`)
const draft = todaysDraft ? withMainEdits(todaysDraft) : null
// Commits are taken from wherever the newest note, draft or published, leaves off. A draft wins a
// tie with the published file for its day, since it's that file plus more.
const newestDraft = drafts.at(-1)
const base = newestDraft && newestDraft.name >= published.name ? newestDraft : published

const clientHead = git('.', 'rev-parse', 'HEAD')
const serverHead = git(SERVER_DIR, 'rev-parse', 'HEAD')
const clientCommits = commitsSince('.', base.meta.clientToSha, true)
const serverCommits = commitsSince(SERVER_DIR, base.meta.serverToSha, false)
console.log(`base ${base.name}: ${clientCommits.length} client, ${serverCommits.length} server commits`)

if (clientCommits.length === 0 && serverCommits.length === 0) {
    setOutput('changed', 'false')
    process.exit(0)
}

const notes = summarize(clientCommits, serverCommits, published.body)
if (!draft && !notes) {
    // The model returned nothing and no PR is open for today: don't open one just to move cursors.
    setOutput('changed', 'false')
    process.exit(0)
}
// Today's open draft is added to; otherwise today's published file is, if there is one already.
const target = draft ?? (published.name === `${today}.md` ? published : null)
const name = target?.name ?? `${today}.md`

// With an open draft, cursors advance even when no bullets were added.
const merged = target && notes ? mergeNotes(target.body, notes) : target?.body ?? notes
// Bullets are grouped under rows of pills, one row per run of bullets with the same pills, hand-edited ones included;
// each row's pills are in order (labels, then tickets, each alphabetically).
const body = tidyPills(merged)
// The page builds the title from the date, so only a hand-written title is carried forward.
const meta = {
    ...(target?.meta.title ? {title: target.meta.title} : {}),
    date: target?.meta.date ?? today,
    clientToSha: clientHead,
    serverToSha: serverHead,
}
writeFileSync(path.join(NOTES_DIR, name), formatNote(meta, body))
setOutput('changed', 'true')
setOutput('file', `${NOTES_DIR}/${name}`)
setOutput('date', meta.date)
setOutput('branch', `${DRAFT_BRANCH_PREFIX}${meta.date}`)
