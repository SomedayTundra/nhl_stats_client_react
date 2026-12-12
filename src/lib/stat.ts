import type {TeamStatEntry} from '@/lib/teamStats.ts'

export const statNames = ['points', 'wins', 'losses', 'otLosses', 'goalsFor', 'goalsAgainst', 'goalDiff', 'winPctg', 'pointPctg'] as const
export type StatType = typeof statNames[number]

// NHL-124: a team's stat over a date range, from its cumulative standings on the range's first day
// (`start`) and on a later day (`end`); on `start` itself it's zero. A tally is the difference
// between the two days. A percentage is worked out over just the games played since `start`, the
// way the NHL works out the season's (winPctg = wins / games played, pointPctg = points / the two
// points each game offers), because the change in the season's percentage could go negative, and
// nobody loses wins or points. Before the team has played a game in the range it's zero.
export function statOverRange(stat: StatType, start: TeamStatEntry, end: TeamStatEntry): number {
    const gamesPlayed = end.gamesPlayed - start.gamesPlayed
    switch (stat) {
        case 'winPctg':
            return gamesPlayed > 0 ? (end.wins - start.wins) / gamesPlayed : 0
        case 'pointPctg':
            return gamesPlayed > 0 ? (end.points - start.points) / (2 * gamesPlayed) : 0
        default:
            return end[stat] - start[stat]
    }
}

// given a StatType, return a UI-usable label
export function statToLabel(stat: StatType): string {
    let label: string
    switch (stat) {
        case 'points':
            label = 'Points'
            break
        case 'wins':
            label = 'Wins'
            break
        case 'losses':
            label = 'Losses'
            break
        case 'otLosses':
            label = 'OT Losses'
            break
        case 'goalsFor':
            label = 'Goals For'
            break
        case 'goalsAgainst':
            label = 'Goals Against'
            break
        case 'goalDiff':
            label = 'Goal Diff'
            break
        case 'winPctg':
            label = 'Win %'
            break
        case 'pointPctg':
            label = 'Points %'
            break
        default:
            label = stat
            break
    }
    return label
}

export function showStatAsPercent(stat: StatType) {
    let showAsPercent = false
    switch (stat) {
        case 'winPctg':
        case 'pointPctg':
            showAsPercent = true
            break
    }
    return showAsPercent
}

// is the given string one of our stat choices? if so, use 'is' so callers can subsequently use it as such without any extra effort
export function isStatType(stat: string): stat is StatType {
    return (statNames as readonly string[]).includes(stat)
}