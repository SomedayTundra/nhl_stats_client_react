import * as React from 'react'
import {JiraIssues as JiraIssuesPage, type JiraTone} from '@somedaytundra/jira'
import {useNavigate, useSearch} from '@tanstack/react-router'

import {API_BASE_URL} from '@/lib/apiConfig.ts'
import {onLocalStorageWrite} from '@/lib/useLocalStorageState.ts'

const STORAGE_KEY_PREFIX = 'nhlStats.jira'

// The pill color of each of the NHL space's components; one not listed here is grey. The names match Jira exactly
// (all upper case), as do the patch note labels in src/lib/patchNoteLabels.json.
const COMPONENT_TONES: Record<string, JiraTone> = {
    'CI/CD': 'amber',
    // the client's areas, which replaced the single "client" component, keep its purple
    AUTH: 'purple',
    CHART: 'purple',
    'FARM RUNS': 'purple',
    'PATCH NOTES': 'purple',
    PLAYOFFS: 'purple',
    QUIZ: 'purple',
    STANDINGS: 'purple',
    THEME: 'purple',
    // the catch-all, kept apart from the areas above in plain grey
    MISC: 'grey',
    JIRA: 'sky',
    SERVER: 'teal',
    TEST: 'rose',
}

// A read-only window onto the NHL Stats Jira space, drawn by @somedaytundra/jira (shared with the SomedayTundra
// dashboard) from the server's /api/jira/NHL proxy. The open issue's key is carried in the URL (?issue=NHL-86) so an
// open issue can be linked to.
export default function JiraIssues() {
    const {issue: selectedKey} = useSearch({strict: false})
    const navigate = useNavigate()

    // the package reads its filter and sort from localStorage once, as it mounts, and writes them itself. When
    // something else changes them here (SettingsSync putting a signed-in user's account settings in use), draw
    // the page afresh so it shows them
    const [storedVersion, setStoredVersion] = React.useState(0)
    React.useEffect(
        () => onLocalStorageWrite((key) => {
            if (key.startsWith(`${STORAGE_KEY_PREFIX}.`)) setStoredVersion((version) => version + 1)
        }),
        []
    )

    return (
        <JiraIssuesPage
            key={storedVersion}
            apiBaseUrl={API_BASE_URL}
            project='NHL'
            selectedKey={selectedKey}
            onSelectKey={(key) => navigate({to: '/jira', search: {issue: key}, replace: true})}
            storageKeyPrefix={STORAGE_KEY_PREFIX}
            componentTones={COMPONENT_TONES}
        />
    )
}
