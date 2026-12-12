// Works out which patch-note labels (the NHL Stats Jira space's components) a client commit gets from the files it
// touched. Used by draft-patch-notes.mjs, and checked by check-patch-note-labels.mjs. Run from the client repo root.
//
// Each label in src/lib/patchNoteLabels.json can have:
//   roots: a page's top-level component(s). Every file a root imports, directly or not, gets the label, so a file
//          shared by several pages (SeasonSelect, TeamLogo, ui/select) gets every one of those pages' labels.
//   paths: glob patterns (repo-relative; * stays within a folder, ** crosses folders) for files the import graph
//          doesn't reach, such as workflows and config.
// MISC is the catch-all: it's dropped whenever a file set also earned some other client label.
// Server commits aren't classified here: every server file is SERVER.

import {existsSync, readFileSync, statSync} from 'node:fs'
import path from 'node:path'

export const LABELS = JSON.parse(readFileSync('src/lib/patchNoteLabels.json', 'utf8'))
export const LABEL_NAMES = new Set(LABELS.map(label => label.name))
export const CATCH_ALL_LABEL = 'MISC'
export const SERVER_LABEL = 'SERVER'

function globToRegExp(glob) {
    let source = ''
    for (let i = 0; i < glob.length; i++) {
        const char = glob[i]
        if (char === '*' && glob[i + 1] === '*') {
            const slash = glob[i + 2] === '/'
            source += slash ? '(?:.*/)?' : '.*'
            i += slash ? 2 : 1
        } else if (char === '*') {
            source += '[^/]*'
        } else {
            source += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        }
    }
    return new RegExp(`^${source}$`)
}

const PATH_RULES = LABELS.flatMap(label => (label.paths ?? []).map(glob => ({label: label.name, pattern: globToRegExp(glob)})))

// Local imports only: '@/x' (src/x) and relative paths, with or without an extension.
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.mjs', '.json', '/index.ts', '/index.tsx']

function resolveImport(fromFile, spec) {
    let base
    if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`
    else if (spec.startsWith('./') || spec.startsWith('../')) base = path.posix.join(path.posix.dirname(fromFile), spec)
    else return null
    const file = EXTENSIONS.map(ext => base + ext).find(candidate => existsSync(candidate) && statSync(candidate).isFile())
    return file ?? null
}

function importsOf(file) {
    if (!/\.(?:ts|tsx|js|mjs)$/.test(file) || !existsSync(file)) return []
    return [...readFileSync(file, 'utf8').matchAll(IMPORT)]
        .map(match => resolveImport(file, match[1]))
        .filter(Boolean)
}

// file -> labels it earns through the import graph, built once from the working tree.
let rootLabels = null
function labelsFromRoots() {
    if (rootLabels) return rootLabels
    rootLabels = new Map()
    for (const label of LABELS) {
        for (const root of label.roots ?? []) {
            const seen = new Set()
            const stack = [root]
            while (stack.length) {
                const file = stack.pop()
                if (seen.has(file) || !existsSync(file)) continue
                seen.add(file)
                stack.push(...importsOf(file))
            }
            for (const file of seen) {
                if (!rootLabels.has(file)) rootLabels.set(file, new Set())
                rootLabels.get(file).add(label.name)
            }
        }
    }
    return rootLabels
}

/** The labels one client file earns, before MISC is dropped; empty if nothing claims it. */
export function labelsForFile(file) {
    const labels = new Set(labelsFromRoots().get(file) ?? [])
    for (const rule of PATH_RULES) if (rule.pattern.test(file)) labels.add(rule.label)
    return labels
}

/** Sorts label names alphabetically and drops MISC when any other client label is present. */
export function orderLabels(labels) {
    const set = new Set(labels)
    if ([...set].some(name => name !== CATCH_ALL_LABEL && name !== SERVER_LABEL)) set.delete(CATCH_ALL_LABEL)
    return [...set].sort(byName)
}

/**
 * Labels for a client commit, from the files it touched. A file nothing claims (for instance one deleted since)
 * counts as MISC. `themeBump` is true when the commit changed which version of @somedaytundra/theme is used: that's
 * a THEME change, though it only shows up as package.json and package-lock.json.
 */
export function labelsForClientCommit(files, {themeBump = false} = {}) {
    const labels = new Set()
    for (const file of files) {
        const own = labelsForFile(file)
        if (own.size === 0) labels.add(CATCH_ALL_LABEL)
        for (const label of own) labels.add(label)
    }
    if (themeBump) labels.add('THEME')
    return orderLabels(labels.size ? labels : [CATCH_ALL_LABEL])
}

/** Every name in its own backticks, so each renders as its own pill: `CHART` `SERVER`, never `CHART + SERVER`. */
export const pillsFor = names => names.map(name => `\`${name}\``).join(' ')

export const formatLabel = labels => pillsFor(orderLabels(labels))

// Alphabetical, but numbers within a name compare as numbers, so NHL-9 sorts before NHL-55.
const byName = (a, b) => a.localeCompare(b, 'en', {numeric: true})

const LEADING_LABEL = /^`([^`]+)`(\s*)/
const LEADING_TICKET = /^(\*\*|\*|)\[([A-Z]+-\d+)]\1(\s*)/

/**
 * The label names in the backticked spans at the start of a bullet's text, and the text after them. A span may hold
 * one name or (the old, combined form) several joined by "+"; both count. `combined` is true when any span held more
 * than one name. Names are matched as written unless `anyCase`, which uppercases them first.
 */
export function leadingLabels(bullet, {anyCase = false} = {}) {
    const names = []
    let combined = false
    let rest = bullet
    for (let m; (m = rest.match(LEADING_LABEL));) {
        const parts = m[1].split('+').map(name => anyCase ? name.trim().toUpperCase() : name.trim())
        if (!parts.every(name => LABEL_NAMES.has(name))) break
        names.push(...parts)
        combined ||= parts.length > 1
        rest = rest.slice(m[0].length)
    }
    return {names, combined, rest}
}

/**
 * The pills at the start of a bullet's text (without its "- "), labels and tickets in any order: its label names as
 * written, its tickets ({id, text}, where text keeps any bold or italic), whether tickets written next to each other
 * were all written with no space between them (`tight`), and the text after them all.
 */
function splitPills(bullet) {
    const names = [], tickets = [], ticketGaps = []
    let rest = bullet
    let gapAfterTicket = null // the whitespace after the last pill, when that pill was a ticket
    for (;;) {
        const labels = leadingLabels(rest)
        names.push(...labels.names)
        if (labels.names.length > 0) gapAfterTicket = null
        rest = labels.rest
        const m = rest.match(LEADING_TICKET)
        if (!m) break
        if (gapAfterTicket !== null) ticketGaps.push(gapAfterTicket)
        tickets.push({id: m[2], text: m[0].trimEnd()})
        gapAfterTicket = m[3]
        rest = rest.slice(m[0].length)
    }
    const tight = ticketGaps.length > 0 && ticketGaps.every(gap => gap === '')
    return {names, tickets, tight, rest}
}

/**
 * Puts the pills at the start of a bullet's text (without its "- ") in order: the ticket ids ([NHL-55], **[NHL-29]**)
 * alphabetically, then one pill per label name, alphabetically. A combined `A + B` label is split into `A` `B`. Names
 * are sorted as written: MISC is not dropped, since a label written by hand says what its author meant. Text after
 * the pills is left alone.
 */
export function orderPills(bullet) {
    const {names, tickets, tight, rest} = splitPills(bullet)
    if (names.length === 0 && tickets.length === 0) return bullet
    // Tickets written with no space between them ([NHL-1][NHL-2]) stay that way; every other gap is one space.
    const ticketPills = [...tickets].sort((a, b) => byName(a.id, b.id)).map(ticket => ticket.text).join(tight ? '' : ' ')
    const labelPills = [...new Set(names)].sort(byName).map(name => `\`${name}\``).join(' ')
    return [ticketPills, labelPills, rest].filter(Boolean).join(' ')
}

/** True for a line that holds nothing but pills: the row a group of bullets sits under. */
export function isPillRow(line) {
    const {names, tickets, rest} = splitPills(line.trim())
    return (names.length > 0 || tickets.length > 0) && rest === ''
}

/**
 * Groups a note body's bullets under rows of pills. Bullets that start with pills (as the draft writes them) lose
 * them, and each run of bullets with the same pills (label names and ticket ids together, in any order) gets one
 * row of those pills, on a line of its own, above it:
 *
 *     `CHART` `STANDINGS` [NHL-113]
 *
 *     - As we run out of room, ...
 *     - As date pickers run out of room, ...
 *
 * A row already in the body (an earlier run's output, or a hand edit) starts a group too, and a bullet with no pills
 * belongs to the group above it, so grouping a body twice changes nothing, and new bullets merged in after a group
 * with the same pills join it. Each `## ` heading starts over. Pills are put in order (orderPills), rows included.
 * Other lines are left alone, apart from blank lines around rows being evened out.
 */
export function tidyPills(body) {
    const eol = body.includes('\r\n') ? '\r\n' : '\n'
    const out = []
    // one blank line between blocks, none at the start
    const push = line => {
        if (line === '' && (out.length === 0 || out.at(-1) === '')) return
        out.push(line)
    }
    const keyOf = ({names, tickets}) =>
        JSON.stringify([[...new Set(names)].sort(byName), [...new Set(tickets.map(t => t.id))].sort(byName)])
    let current = null
    let afterRow = false
    for (const line of body.split(/\r?\n/)) {
        if (afterRow && line.trim() !== '') push('')
        afterRow = false
        if (/^##\s/.test(line)) current = null
        if (isPillRow(line)) {
            current = keyOf(splitPills(line.trim()))
            push('')
            push(orderPills(line.trim()))
            afterRow = true
            continue
        }
        if (!line.startsWith('- ')) {
            push(line.trim() === '' ? '' : line)
            continue
        }
        const pills = splitPills(line.slice(2))
        if (pills.names.length === 0 && pills.tickets.length === 0) {
            push(line)
            continue
        }
        const key = keyOf(pills)
        if (key !== current) {
            current = key
            const ordered = orderPills(line.slice(2))
            const row = ordered.slice(0, ordered.length - pills.rest.length).trimEnd()
            push('')
            push(row)
            push('')
        }
        push(`- ${pills.rest}`)
    }
    while (out.at(-1) === '') out.pop()
    return out.join(eol)
}
