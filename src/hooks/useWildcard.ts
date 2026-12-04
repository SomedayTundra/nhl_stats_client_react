import {useQuery} from '@tanstack/react-query'
import {apiFetch} from '@/lib/apiFetch.ts'
import type {WildcardPayload} from '@/lib/wildcard.ts'

// GET /api/wildcard/{seasonId} -> that season's wildcard standings (see lib/wildcard.ts).
//
// A finished season's are fixed, so they're cached for good. A season still being played gets a
// new snapshot once a day from the server's farm, so those go stale after a while instead.
//
export function useWildcard(seasonId: string) {
    return useQuery<WildcardPayload>({
        queryKey: ['wildcard', seasonId],
        queryFn: ({signal}) => apiFetch<WildcardPayload>(`/wildcard/${seasonId}`, {signal}),
        enabled: seasonId !== '',
        staleTime: (query) => (query.state.data?.final ? Infinity : 10 * 60 * 1000),
    })
}
