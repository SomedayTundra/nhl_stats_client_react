// the payload of GET /api/wildcard/{seasonId}: a season's wildcard standings, built by the server
// from the NHL's daily standings (see app/lib/wildcard.py there). `date` is the standings date the
// snapshot is from - yesterday while the season is being played, its last day once it's over
// (`final`). A season that didn't use the wildcard format (before 2013-14, 2019-20, 2020-21) or
// hasn't started comes back with no conferences and a null date.

export type WildcardTeam = {
    teamAbbrev: string
    teamName: string
    teamCommonName: string
    placeName: string
    // the NHL's own crest URLs; the filename at the end is what our /nhl_team_info/logo serves
    teamLogo: string
    teamLogoDark?: string | null
    gamesPlayed: number
    wins: number
    losses: number
    otLosses: number
    points: number
    pointPctg: number
    // regulation wins only became a tiebreaker in 2019-20; the NHL still reports them for older
    // seasons, but leaves either one out on occasion
    regulationWins: number | null
    regulationPlusOtWins: number | null
    goalsFor: number
    goalsAgainst: number
    goalDifferential: number
    l10Wins: number | null
    l10Losses: number | null
    l10OtLosses: number | null
    streakCode: string | null
    streakCount: number | null
    // x/y/z/p/e once a team has clinched or been eliminated; absent until then
    clinchIndicator?: string | null
    divisionSequence: number
    conferenceSequence: number
    wildcardSequence: number
    leagueSequence: number
}

export type WildcardDivision = {
    name: string
    abbrev: string
    // the division's top three, in order
    teams: WildcardTeam[]
}

export type WildcardConference = {
    name: string
    abbrev: string
    divisions: WildcardDivision[]
    // everyone else in the conference, in wildcard order: the first two hold the wildcard spots
    wildcard: WildcardTeam[]
}

export type WildcardPayload = {
    seasonId: number
    date: string | null
    final: boolean
    // West first, then East
    conferences: WildcardConference[]
}

// how many of a conference's wildcard list make the playoffs
export const WILDCARD_SPOTS = 2

// a crest URL's filename, which is what our /nhl_team_info/logo endpoint is keyed on
export function logoFilename(url: string | null | undefined): string {
    return url?.split('/').pop()?.split('?')[0] ?? ''
}
