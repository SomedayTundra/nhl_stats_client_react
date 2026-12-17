import {loadPatchNotes, PatchNotes as PatchNotesList} from '@somedaytundra/patch-notes'
import patchNoteLabels from '@/lib/patchNoteLabels.json'

// The page and its pills come from @somedaytundra/patch-notes, shared with the SomedayTundra dashboard. What's ours
// is the notes themselves: patch-notes/YYYY-MM-DD.md at the repo root (not src/), bundled at build time, so there's
// nothing to fetch and nothing that can fail to load.
const notes = loadPatchNotes(import.meta.glob<string>('/patch-notes/*.md', {query: '?raw', import: 'default', eager: true}))
const labels = patchNoteLabels.map(label => label.name)
// [DSH-1] turns up in notes about changes shared with the dashboard
const ticketProjects = ['NHL', 'DSH']

export default function PatchNotes() {
    return <PatchNotesList notes={notes} labels={labels} ticketProjects={ticketProjects}/>
}
