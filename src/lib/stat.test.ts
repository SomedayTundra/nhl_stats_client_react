import {describe, expect, it} from 'vitest'
import type {TeamStatEntry} from '@/lib/teamStats.ts'
import {chartStatValue, gameDayEntries, leagueAverageByDate, rangeStartByTeam} from '@/lib/stat.ts'

function entry(teamAbbrev: string, date: string, stats: Partial<TeamStatEntry>): TeamStatEntry {
    return {
        date, teamAbbrev, teamName: teamAbbrev, teamCommonName: teamAbbrev, logo: `${teamAbbrev}.svg`,
        gamesPlayed: 0, winPctg: 0, wins: 0, losses: 0, otLosses: 0, points: 0, pointPctg: 0,
        goalsFor: 0, goalsAgainst: 0, goalDiff: 0,
        ...stats,
    }
}

// two teams over three days, sent one team's days after the other's (as the server does), and not in date order
const ENTRIES: TeamStatEntry[] = [
    entry('AAA', '2025-12-02', {gamesPlayed: 11, wins: 6, points: 13, goalDiff: 4}),
    entry('AAA', '2025-12-01', {gamesPlayed: 10, wins: 5, points: 11, goalDiff: 3}),
    entry('AAA', '2025-12-03', {gamesPlayed: 12, wins: 6, points: 13, goalDiff: 1}),
    entry('BBB', '2025-12-01', {gamesPlayed: 10, wins: 3, points: 7, goalDiff: -5}),
    entry('BBB', '2025-12-02', {gamesPlayed: 10, wins: 3, points: 7, goalDiff: -5}),
    entry('BBB', '2025-12-03', {gamesPlayed: 11, wins: 4, points: 9, goalDiff: -2}),
]

describe('rangeStartByTeam', () => {
    it("finds each team's earliest day, whatever order the days come in", () => {
        const rangeStarts = rangeStartByTeam(ENTRIES)
        expect(rangeStarts.get('AAA')?.date).toBe('2025-12-01')
        expect(rangeStarts.get('BBB')?.date).toBe('2025-12-01')
    })
})

describe('chartStatValue', () => {
    it("is the season-to-date stat without range starts, and the stat since the range's first day with them", () => {
        const day3 = ENTRIES[2]
        expect(chartStatValue('points', day3, null)).toBe(13)
        expect(chartStatValue('points', day3, rangeStartByTeam(ENTRIES))).toBe(2)
    })
})

describe('leagueAverageByDate', () => {
    it("averages every team's season-to-date value on each date", () => {
        const averages = leagueAverageByDate('points', ENTRIES, null)
        expect(Object.fromEntries(averages)).toEqual({'2025-12-01': 9, '2025-12-02': 10, '2025-12-03': 11})
    })

    it('averages a stat that can go negative', () => {
        expect(leagueAverageByDate('goalDiff', ENTRIES, null).get('2025-12-01')).toBe(-1)
    })

    it('averages the range values in Range mode, starting from zero on the first day', () => {
        const averages = leagueAverageByDate('points', ENTRIES, rangeStartByTeam(ENTRIES))
        expect(Object.fromEntries(averages)).toEqual({'2025-12-01': 0, '2025-12-02': 1, '2025-12-03': 2})
    })

    it("averages each team's own percentage over the range", () => {
        // by 12-03, AAA has won 1 of 2 games since 12-01 (.500) and BBB 1 of 1 (1.000)
        const averages = leagueAverageByDate('winPctg', ENTRIES, rangeStartByTeam(ENTRIES))
        expect(averages.get('2025-12-03')).toBeCloseTo(0.75)
    })

    it('averages over just the teams with standings that day', () => {
        const averages = leagueAverageByDate('points', [...ENTRIES, entry('CCC', '2025-12-03', {points: 2})], null)
        expect(averages.get('2025-12-02')).toBe(10)
        expect(averages.get('2025-12-03')).toBe(8)
    })
})

describe('gameDayEntries', () => {
    it("keeps each team's first day and the days its games played went up", () => {
        const dates = (abbrev: string) => [...gameDayEntries(ENTRIES)].filter((day) => day.teamAbbrev === abbrev).map((day) => day.date).sort()
        // AAA played every day; BBB sat out 12-02
        expect(dates('AAA')).toEqual(['2025-12-01', '2025-12-02', '2025-12-03'])
        expect(dates('BBB')).toEqual(['2025-12-01', '2025-12-03'])
    })

    it('keeps the first day even when no game was played on it', () => {
        const idle = [entry('CCC', '2025-12-02', {gamesPlayed: 4}), entry('CCC', '2025-12-01', {gamesPlayed: 4})]
        expect([...gameDayEntries(idle)].map((day) => day.date)).toEqual(['2025-12-01'])
    })
})
