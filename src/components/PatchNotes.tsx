import type {Element, ElementContent, Root, RootContent} from 'hast'
import Markdown, {type Components} from 'react-markdown'
import {patchNotes} from '@/lib/patchNotes.ts'
import patchNoteLabels from '@/lib/patchNoteLabels.json'

// Bullets are grouped under a row of pills: any ticket ids first, then inline-code labels naming the areas they
// touch, one name per code span: a client component from the NHL Stats Jira space (`CHART`) or `SERVER`, several
// written side by side (`CHART` `SERVER`).
// A code span holding exactly one name from patchNoteLabels.json renders as a grey pill, and one holding only a
// ticket id renders as a ticket pill; any other inline code is left as ordinary code.
const LABELS = new Set(patchNoteLabels.map(label => label.name))
const CATEGORIES = new Set(['new', 'improved', 'fixed', 'misc'])

// Jira ticket ids, bare (NHL-86) or bracketed ([NHL-86]), render as orange pills showing the bare id.
const TICKET = /\[(NHL|DSH)-\d+]|\bNHL-\d+\b/g
const NO_TICKET_PILLS = new Set(['code', 'pre', 'a'])

function ticketPills(text: string): ElementContent[] {
    const out: ElementContent[] = []
    let last = 0
    for (const match of text.matchAll(TICKET)) {
        if (match.index > last) out.push({type: 'text', value: text.slice(last, match.index)})
        out.push({
            type: 'element',
            tagName: 'span',
            properties: {className: ['patch-notes-ticket']},
            children: [{type: 'text', value: match[0].replace(/^\[|]$/g, '')}],
        })
        last = match.index + match[0].length
    }
    if (last < text.length) out.push({type: 'text', value: text.slice(last)})
    return out
}

const CODE_TICKET = /^\[?NHL-\d+]?$/
const isBlank = (node: RootContent) => node.type === 'text' && node.value.trim() === ''

// A node that renders as a pill: a ticket pill, a code span the code() renderer below turns into label or
// ticket pills, or bold/italic wrapping a single pill (**[NHL-29]**).
function isPill(node: RootContent): boolean {
    if (node.type !== 'element') return false
    const classes = node.properties.className
    if (node.tagName === 'span' && Array.isArray(classes) && classes.includes('patch-notes-ticket')) return true
    if (node.tagName === 'code') {
        const [text] = node.children
        return node.children.length === 1 && text.type === 'text' && (LABELS.has(text.value) || CODE_TICKET.test(text.value))
    }
    if (node.tagName === 'strong' || node.tagName === 'em') {
        const content = node.children.filter(child => !isBlank(child))
        return content.length === 1 && isPill(content[0])
    }
    return false
}

// Pills that follow one another are spaced only by a gap of their own (the label pill's margin-right),
// so drop the typed whitespace between them, and give a ticket pill followed by another pill the same gap.
function tightenPills(children: RootContent[]): RootContent[] {
    const out = children.filter((child, i) =>
        !(isBlank(child) && i > 0 && i < children.length - 1 && isPill(children[i - 1]) && isPill(children[i + 1])))
    out.forEach((child, i) => {
        if (child.type !== 'element' || !isPill(child) || !out[i + 1] || !isPill(out[i + 1])) return
        const classes = child.properties.className
        child.properties.className = [...(Array.isArray(classes) ? classes : []), 'patch-notes-pill-gap']
    })
    return out
}

// Rehype plugin: splits ticket ids out of text nodes, leaving code and links alone, then evens out the
// spacing between neighboring pills, and marks a paragraph holding nothing but pills as the pill row that heads
// a group of bullets.
function rehypeTicketPills() {
    const visit = (node: Root | Element) => {
        const children: RootContent[] = node.children
        node.children = tightenPills(children.flatMap((child): RootContent[] => {
            if (child.type === 'text') return ticketPills(child.value)
            if (child.type === 'element' && !NO_TICKET_PILLS.has(child.tagName)) visit(child)
            return [child]
        })) as Element['children']
        if (node.type === 'element' && node.tagName === 'p' && node.children.some(isPill)
            && node.children.every(child => isBlank(child) || isPill(child))) {
            const classes = node.properties.className
            node.properties.className = [...(Array.isArray(classes) ? classes : []), 'patch-notes-pill-row']
        }
    }
    return (tree: Root) => visit(tree)
}
const rehypePlugins = [rehypeTicketPills]

const markdownComponents: Components = {
    code({children, className}) {
        if (typeof children === 'string') {
            if (LABELS.has(children)) return <span className='patch-notes-tag'>{children}</span>
            if (CODE_TICKET.test(children)) {
                const classes = ['patch-notes-ticket', className].filter(Boolean).join(' ')
                return <span className={classes}>{children.replace(/^\[|]$/g, '')}</span>
            }
        }
        return <code className={className}>{children}</code>
    },
    h2({children}) {
        const text = (typeof children === 'string') ? children.toLocaleLowerCase() : ''
        return <h2 data-category={CATEGORIES.has(text) ? text : undefined}>{children}</h2>
    }
}

// One card per day of published notes, newest first; the title carries the date. The notes are bundled at build time (see
// patchNotes.ts), so there's nothing to fetch and nothing that can fail to load.
export default function PatchNotes() {
    return (
        <div className='patch-notes mx-auto max-w-3xl px-4 py-6 flex flex-col gap-6'>
            {patchNotes.length === 0 && <p>No patch notes have been published yet.</p>}
            {patchNotes.map(note => (
                <article key={note.id} className='patch-notes-release'>
                    <header className='patch-notes-release-header'>
                        <h2>{note.title}</h2>
                    </header>
                    <div className='patch-notes-body'>
                        <Markdown components={markdownComponents} rehypePlugins={rehypePlugins}>{note.body}</Markdown>
                    </div>
                </article>
            ))}
        </div>
    )
}
