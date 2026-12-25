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

// NHL-124: each team's standings on the first day of a date range, the baseline statOverRange measures from. That's
// the team's earliest day in the entries, found by date rather than by position: the server sends one team's days
// after another's
export function rangeStartByTeam(entries: readonly TeamStatEntry[]): Map<string, TeamStatEntry> {
    const rangeStarts = new Map<string, TeamStatEntry>()
    entries.forEach((entry) => {
        const rangeStart = rangeStarts.get(entry.teamAbbrev)
        if (rangeStart === undefined || entry.date < rangeStart.date) {
            rangeStarts.set(entry.teamAbbrev, entry)
        }
    })
    return rangeStarts
}

// NHL-82: the entries the chart's "Game days only" option keeps a point for: each team's first day in the entries (where
// its line starts, and in Range mode its zero), then every day its gamesPlayed went up from its day before, the days it
// played. A team's stats only change on those days, so leaving the rest out only drops the flat stretches between its
// games. Found by date, like rangeStartByTeam, since the server sends one team's days after another's
export function gameDayEntries(entries: readonly TeamStatEntry[]): Set<TeamStatEntry> {
    const byTeam = new Map<string, TeamStatEntry[]>()
    entries.forEach((entry) => {
        const days = byTeam.get(entry.teamAbbrev) ?? []
        days.push(entry)
        byTeam.set(entry.teamAbbrev, days)
    })
    const gameDays = new Set<TeamStatEntry>()
    byTeam.forEach((days) => {
        days.sort((a, b) => a.date.localeCompare(b.date))
        days.forEach((day, index) => {
            if (index === 0 || day.gamesPlayed > days[index - 1].gamesPlayed) {
                gameDays.add(day)
            }
        })
    })
    return gameDays
}

// the value a team's chart line plots for one day: its season-to-date stat, or, given the range's first-day standings
// (rangeStartByTeam), its stat over the range so far
export function chartStatValue(stat: StatType, entry: TeamStatEntry, rangeStarts: ReadonlyMap<string, TeamStatEntry> | null): number {
    const rangeStart = rangeStarts?.get(entry.teamAbbrev)
    return rangeStart ? statOverRange(stat, rangeStart, entry) : entry[stat]
}

// NHL-99: the league average on each date (keyed 'YYYY-MM-DD'): the mean, over every team with standings that day
// (not just the teams picked for the chart), of the value its own line would plot (chartStatValue). So it follows the
// chart's stat and its Range/Season mode, and in Range mode it starts at zero on the From date like the teams do. A
// percentage is averaged team by team, as the average team's percentage, rather than pooled over the league's games.
export function leagueAverageByDate(stat: StatType, entries: readonly TeamStatEntry[], rangeStarts: ReadonlyMap<string, TeamStatEntry> | null): Map<string, number> {
    const totals = new Map<string, { sum: number, count: number }>()
    entries.forEach((entry) => {
        const total = totals.get(entry.date) ?? {sum: 0, count: 0}
        total.sum += chartStatValue(stat, entry, rangeStarts)
        total.count += 1
        totals.set(entry.date, total)
    })
    return new Map(Array.from(totals, ([date, {sum, count}]) => [date, sum / count]))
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