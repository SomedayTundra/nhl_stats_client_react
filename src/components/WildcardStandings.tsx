import * as React from 'react'
import TeamLogo from '@/components/TeamLogo.tsx'
import {useWildcard} from '@/hooks/useWildcard.ts'
import {formatApiDateForDisplay} from '@/lib/date.ts'
import {seasonIdToLabel} from '@/lib/season.ts'
import {useLocalStorageState} from '@/lib/useLocalStorageState.ts'
import {cn} from '@/lib/utils.ts'
import {logoFilename, WILDCARD_SPOTS, type WildcardConference, type WildcardTeam} from '@/lib/wildcard.ts'

type WildcardStandingsProps = {
    // the seasonId whose wildcard standings to show, e.g. '20262027'
    seasonId: string
}

const MISSING = '—'

// what the NHL's clinch letters mean, for the tooltip on each one and the legend under the tables,
// and the color each letter (and its legend entry) wears - per theme, see --clinch-* in index.css.
// "e" stays muted: being eliminated isn't something to highlight
const CLINCH: Record<string, {meaning: string; className: string}> = {
    p: {meaning: "Clinched Presidents' Trophy", className: 'text-(--clinch-p)'},
    z: {meaning: 'Clinched conference', className: 'text-(--clinch-z)'},
    y: {meaning: 'Clinched division', className: 'text-(--clinch-y)'},
    x: {meaning: 'Clinched playoff berth', className: 'text-(--clinch-x)'},
    e: {meaning: 'Eliminated from playoff contention', className: 'text-st-muted'},
}

// a row's place in its section: 1-3 within a division, or its spot in the conference's wildcard
// race. outOfPlayoffs is a wildcard row below the cutoff, which is drawn a little dimmer
type Row = {team: WildcardTeam; rank: number; inWildcardSpot: boolean; outOfPlayoffs: boolean}

type Column = {
    id: string
    header: string
    title: string
    align: 'left' | 'center'
    // which way a first click sorts: standings order and names read top-down, stats biggest-first
    firstDesc: boolean
    sortValue: (row: Row) => number | string
    cell: (row: Row) => React.ReactNode
}

function formatPctg(value: number) {
    return value.toFixed(3).replace(/^0/, '')
}

function formatLastTen({l10Wins, l10Losses, l10OtLosses}: WildcardTeam) {
    if (l10Wins == null || l10Losses == null || l10OtLosses == null) return MISSING
    return `${l10Wins}-${l10Losses}-${l10OtLosses}`
}

// a streak as a signed number, so a sort puts the longest winning streaks at one end and the
// longest skids at the other (OT losses count as the losing side)
function streakValue({streakCode, streakCount}: WildcardTeam) {
    if (!streakCode || streakCount == null) return 0
    return streakCode === 'W' ? streakCount : -streakCount
}

function GoalDiff({value, dimmed}: {value: number; dimmed: boolean}) {
    const textColor = value > 0
        ? (dimmed ? 'text-(--wildcard-out-gdiff-positive)' : 'text-gdiff-positive')
        : value < 0
            ? (dimmed ? 'text-(--wildcard-out-gdiff-negative)' : 'text-gdiff-negative')
            : ''
    return <span className={cn('tabular-nums font-semibold', textColor)}>{value > 0 ? `+${value}` : value}</span>
}

function numberColumn(id: string, header: string, title: string, value: (team: WildcardTeam) => number | null): Column {
    return {
        id, header, title, align: 'center', firstDesc: true,
        sortValue: (row) => value(row.team) ?? -Infinity,
        cell: (row) => value(row.team) ?? MISSING,
    }
}

const COLUMNS: Column[] = [
    {
        id: 'rank', header: '#', title: 'Standings order', align: 'center', firstDesc: false,
        sortValue: (row) => row.rank,
        cell: (row) => row.inWildcardSpot ? `WC${row.rank}` : row.rank,
    },
    {
        id: 'team', header: 'Team', title: 'Team', align: 'left', firstDesc: false,
        sortValue: (row) => row.team.teamCommonName,
        cell: ({team}) => (
            <div className='flex items-center gap-2'>
                <TeamLogo
                    className='h-8 w-8 shrink-0'
                    logo={logoFilename(team.teamLogo)}
                    logoDark={team.teamLogoDark ? logoFilename(team.teamLogoDark) : null}
                    fallbackUrl={team.teamLogo}
                    darkFallbackUrl={team.teamLogoDark ?? undefined}
                    size='2x'
                    alt=''
                    loading='lazy'
                />
                <span className='whitespace-nowrap' title={team.teamName}>{team.teamCommonName}</span>
                {team.clinchIndicator && (
                    <span
                        className={cn('text-xs font-semibold', CLINCH[team.clinchIndicator]?.className ?? 'text-st-muted')}
                        title={CLINCH[team.clinchIndicator]?.meaning ?? ''}
                    >
                        {team.clinchIndicator}
                    </span>
                )}
            </div>
        ),
    },
    numberColumn('gamesPlayed', 'GP', 'Games played', (t) => t.gamesPlayed),
    numberColumn('wins', 'W', 'Wins', (t) => t.wins),
    numberColumn('losses', 'L', 'Losses', (t) => t.losses),
    numberColumn('otLosses', 'OT', 'Overtime/shootout losses', (t) => t.otLosses),
    {...numberColumn('points', 'PTS', 'Points', (t) => t.points), cell: ({team}) => <span className='font-semibold'>{team.points}</span>},
    {...numberColumn('pointPctg', 'P%', 'Points percentage', (t) => t.pointPctg), cell: ({team}) => formatPctg(team.pointPctg)},
    numberColumn('regulationWins', 'RW', 'Regulation wins', (t) => t.regulationWins),
    numberColumn('regulationPlusOtWins', 'ROW', 'Regulation plus overtime wins', (t) => t.regulationPlusOtWins),
    {...numberColumn('goalDifferential', 'DIFF', 'Goal differential', (t) => t.goalDifferential), cell: ({team, outOfPlayoffs}) => <GoalDiff value={team.goalDifferential} dimmed={outOfPlayoffs}/>},
    {
        id: 'l10', header: 'L10', title: 'Last 10 games (W-L-OT)', align: 'center', firstDesc: true,
        // more wins first, then fewer regulation losses
        sortValue: ({team}) => (team.l10Wins ?? -1) * 100 - (team.l10Losses ?? 0),
        cell: ({team}) => formatLastTen(team),
    },
    {
        id: 'streak', header: 'STRK', title: 'Current streak', align: 'center', firstDesc: true,
        sortValue: ({team}) => streakValue(team),
        cell: ({team}) => team.streakCode && team.streakCount != null ? `${team.streakCode}${team.streakCount}` : MISSING,
    },
]

type Sorting = {id: string; desc: boolean}
const DEFAULT_SORTING: Sorting = {id: 'rank', desc: false}

function sortRows(rows: Row[], sorting: Sorting): Row[] {
    const column = COLUMNS.find((c) => c.id === sorting.id) ?? COLUMNS[0]
    const direction = sorting.desc ? -1 : 1
    return [...rows].sort((a, b) => {
        const av = column.sortValue(a)
        const bv = column.sortValue(b)
        const compared = typeof av === 'string' || typeof bv === 'string'
            ? String(av).localeCompare(String(bv))
            : av - bv
        // ties keep standings order, whichever way the column runs
        return compared !== 0 ? compared * direction : a.rank - b.rank
    })
}

function ConferenceTable({conference, sorting, onSort}: {conference: WildcardConference; sorting: Sorting; onSort: (id: string) => void}) {
    // the line under the last wildcard spot only means something in standings order; in any other
    // order the "WC1"/"WC2" rank labels still say who holds the spots
    const showCutoff = sorting.id === 'rank' && !sorting.desc

    const sections = [
        ...conference.divisions.map((division) => ({
            name: division.name,
            rows: division.teams.map((team, index) => ({team, rank: index + 1, inWildcardSpot: false, outOfPlayoffs: false})),
        })),
        {
            name: 'Wild Card',
            rows: conference.wildcard.map((team, index) => ({
                team, rank: index + 1, inWildcardSpot: index < WILDCARD_SPOTS, outOfPlayoffs: index >= WILDCARD_SPOTS,
            })),
        },
    ]

    return (
        <div className='border rounded-lg overflow-x-auto'>
            <table className='w-full text-sm'>
                <caption className='caption-top text-left px-3 py-2 font-semibold text-base bg-(--table-header-bg)'>
                    {conference.name} Conference
                </caption>
                <thead>
                <tr>
                    {COLUMNS.map((column) => {
                        const sorted = sorting.id === column.id
                        return (
                            <th
                                key={column.id}
                                title={column.title}
                                aria-sort={sorted ? (sorting.desc ? 'descending' : 'ascending') : 'none'}
                                onClick={() => onSort(column.id)}
                                className={cn(
                                    'h-8 px-2 font-semibold whitespace-nowrap cursor-pointer select-none hover:bg-accent hover:text-accent-foreground',
                                    'shadow-[inset_0_-2px_0_var(--table-border)] bg-(--table-header-bg)',
                                    column.align === 'left' ? 'text-left' : 'text-center',
                                )}
                            >
                                {column.header}
                                {sorted ? (sorting.desc ? ' ▼' : ' ▲') : null}
                            </th>
                        )
                    })}
                </tr>
                </thead>
                {sections.map((section) => (
                    <tbody key={section.name}>
                    <tr>
                        <th colSpan={COLUMNS.length} scope='colgroup' className='px-3 pt-3 pb-1 text-left text-xs font-semibold uppercase tracking-wide text-st-muted'>
                            {section.name}
                        </th>
                    </tr>
                    {sortRows(section.rows, sorting).map((row) => (
                        <tr
                            key={row.team.teamAbbrev}
                            className={cn(
                                'transition-colors hover:bg-muted border-t',
                                // the same fill a row gets on hover, standing on every row out of the playoffs
                                row.outOfPlayoffs && 'bg-muted text-(--wildcard-out-text)',
                                showCutoff && row.inWildcardSpot && row.rank === WILDCARD_SPOTS && 'border-b-3 border-b-(--table-border)',
                            )}
                        >
                            {COLUMNS.map((column) => (
                                <td
                                    key={column.id}
                                    className={cn(
                                        'px-2 py-1 align-middle tabular-nums',
                                        column.align === 'left' ? 'text-left' : 'text-center',
                                        column.id === 'rank' && 'text-st-muted text-xs',
                                        column.id === 'rank' && row.inWildcardSpot && 'font-semibold text-st-ink',
                                    )}
                                >
                                    {column.cell(row)}
                                </td>
                            ))}
                        </tr>
                    ))}
                    </tbody>
                ))}
            </table>
        </div>
    )
}

// the key to whichever clinch letters this snapshot uses, each entry in its letter's color
function ClinchLegend({letters, className}: {letters: Set<string>; className?: string}) {
    const entries = Object.entries(CLINCH).filter(([letter]) => letters.has(letter))
    if (entries.length === 0) {
        return null
    }
    return (
        <p className={cn('text-xs font-semibold text-st-muted', className)}>
            {entries.map(([letter, {meaning, className: letterClassName}], index) => (
                <React.Fragment key={letter}>
                    {index > 0 && ' · '}
                    <span className={letterClassName}>{letter}: {meaning}</span>
                </React.Fragment>
            ))}
        </p>
    )
}

export default function WildcardStandings({seasonId}: WildcardStandingsProps) {
    const {data, isPending, error} = useWildcard(seasonId)
    // one sort shared by both conferences, so the two tables always read the same way
    const [sorting, setSorting] = useLocalStorageState<Sorting>('nhlStats.wildcard.sorting', DEFAULT_SORTING)

    const handleSort = (id: string) => {
        setSorting((current) => current.id === id
            ? {id, desc: !current.desc}
            : {id, desc: COLUMNS.find((c) => c.id === id)?.firstDesc ?? false})
    }

    if (seasonId === '' || isPending) {
        return <p className='bracket-message'>Loading...</p>
    }
    if (error) {
        return <p className='bracket-message'>An error occurred: {error.message}</p>
    }
    if (data.conferences.length === 0 || data.date === null) {
        return <p className='bracket-message'>No wildcard standings for {seasonIdToLabel(seasonId)}</p>
    }

    const clinchLetters = new Set(data.conferences.flatMap((conference) => [
        ...conference.divisions.flatMap((division) => division.teams),
        ...conference.wildcard,
    ]).map((team) => team.clinchIndicator).filter((letter): letter is string => !!letter))

    return (
        <div className='p-4 flex flex-col gap-3'>
            <p className='text-sm text-st-muted'>
                {data.final
                    ? `Final regular-season standings (${formatApiDateForDisplay(data.date)})`
                    : `Standings as of ${formatApiDateForDisplay(data.date)}`}
            </p>
            {/* West on the left, East on the right. Each table needs ~44rem, so below room for two of
                those plus the gap (89rem of this container) they stack, and the footnote is repeated
                under the first table with an extra half line before the second one starts */}
            <div className='@container'>
                <div className='grid gap-4 grid-cols-1 @min-[89rem]:grid-cols-2 items-start'>
                    {data.conferences.map((conference, index) => (
                        <div key={conference.name} className='min-w-0 flex flex-col gap-3'>
                            <ConferenceTable conference={conference} sorting={sorting} onSort={handleSort}/>
                            {index < data.conferences.length - 1 && (
                                <ClinchLegend letters={clinchLetters} className='mb-[0.5lh] @min-[89rem]:hidden'/>
                            )}
                        </div>
                    ))}
                </div>
            </div>
            <ClinchLegend letters={clinchLetters}/>
        </div>
    )
}
