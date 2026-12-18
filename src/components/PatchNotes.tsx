import {loadPatchNotes, PatchNotes as PatchNotesList, type PatchNoteTicketLinkProps} from '@somedaytundra/patch-notes'
import {Link} from '@tanstack/react-router'
import patchNoteLabels from '@/lib/patchNoteLabels.json'

// The page and its pills come from @somedaytundra/patch-notes, shared with the SomedayTundra dashboard. What's ours
// is the notes themselves: patch-notes/YYYY-MM-DD.md at the repo root (not src/), bundled at build time, so there's
// nothing to fetch and nothing that can fail to load.
const notes = loadPatchNotes(import.meta.glob<string>('/patch-notes/*.md', {query: '?raw', import: 'default', eager: true}))
const labels = patchNoteLabels.map(label => label.name)
// [DSH-1] turns up in notes about changes shared with the dashboard
const ticketProjects = ['NHL', 'DSH']

// An NHL ticket pill opens that issue on our Jira page (its overlay reads ?issue=). A DSH ticket stays a plain pill:
// the Jira page shows only the NHL space, and the server won't serve another space's issue through it.
function TicketLink({ticket, className, children}: PatchNoteTicketLinkProps) {
    if (!ticket.startsWith('NHL-')) return <span className={className}>{children}</span>
    return (
        <Link to='/jira' search={{issue: ticket}} className={className} title={`Open ${ticket} on the Jira page`}>
            {children}
        </Link>
    )
}

export default function PatchNotes() {
    return <PatchNotesList notes={notes} labels={labels} ticketProjects={ticketProjects} ticketLink={TicketLink}/>
}
