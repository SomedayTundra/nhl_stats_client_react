import {keepPreviousData, useQuery} from '@tanstack/react-query'
import {apiFetch} from '@/lib/apiFetch.ts'
import type {NhlBracketPayload} from '@/lib/playoffBracket.ts'

// GET /api/playoffs/{year} -> that postseason's full bracket.
//
// The backend takes the single year the Cup was awarded in, which is the back half of a seasonId ('20242025' -> 2025).
//
// keepPrevious holds on to the last season's payload while a newly chosen one loads, for a caller
// that would rather show stale data for a moment than flash an empty state between seasons.
//
export function usePlayoffs(seasonId: string, {keepPrevious = false}: {keepPrevious?: boolean} = {}) {
    const year = seasonId ? Number(seasonId.slice(4, 8)) : undefined

    return useQuery<NhlBracketPayload>({
        queryKey: ['playoffs', year],
        queryFn: ({signal}) => apiFetch<NhlBracketPayload>(`/playoffs/${year}`, {signal}),
        enabled: year !== undefined,
        staleTime: Infinity,    // this data never changes, especially once it's in Mongo
        placeholderData: keepPrevious ? keepPreviousData : undefined,
    })
}
