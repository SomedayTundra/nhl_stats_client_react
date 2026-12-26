import * as React from 'react'
import 'react-calendar/dist/Calendar.css'
import DatePickerWithNav from '@/components/DatePickerWithNav.tsx'
import {SeasonSelect} from '@/components/SeasonSelect.tsx'
import TeamChooser from '@/components/TeamChooser.tsx'
import {deserializeDate, getYesterday, limitDateToYesterday, parseApiDateString, serializeDate} from '@/lib/date.ts'
import {useLocalStorageState} from '@/lib/useLocalStorageState.ts'
import {useSeasonInfo} from '@/hooks/useSeasonInfo.ts'
import {useTeamStats} from '@/hooks/useTeamStats.ts'
import TeamLogo from '@/components/TeamLogo.tsx'
import {
    createColumnHelper,
    createSortedRowModel,
    metaHelper,
    rowSortingFeature,
    sortFn_alphanumeric,
    tableFeatures,
    useTable,
    type SortingState,
    type SortFn,
} from '@tanstack/react-table'
import {cn} from '@/lib/utils.ts'
import type {TeamStatEntry} from '@/lib/teamStats.ts'

const CLASS_TD = 'p-2 align-middle'
const CLASS_TD_CENTER = `${CLASS_TD} text-center`
const CLASS_TH_BASE = 'h-8 px-4 align-middle font-semibold hover:bg-accent hover:text-accent-foreground cursor-pointer select-none'
const CLASS_TH_LEFT = CLASS_TH_BASE + ' text-left'
const CLASS_TH_CENTER = CLASS_TH_BASE + ' text-center'

const features = tableFeatures({
    rowSortingFeature,
    sortedRowModel: createSortedRowModel(),
    sortFns: {alphanumeric: sortFn_alphanumeric},
    columnMeta: metaHelper<{ align: 'left' | 'center'; cellClassName: string, headerClassName?: string, }>(),
})

const helper = createColumnHelper<typeof features, TeamStatEntry>()

const MISSING = '—'

type NumericField = {
    [K in keyof TeamStatEntry]-?: TeamStatEntry[K] extends number | null | undefined ? K : never
}[keyof TeamStatEntry]

function sortByFields(...fields: NumericField[]): SortFn<typeof features, TeamStatEntry> {
    return (rowA, rowB) => {
        for(const field of fields) {
            const a = rowA.original[field] ?? -Infinity
            const b = rowB.original[field] ?? -Infinity
            if(a !== b) return (a > b) ? 1 : -1
        }
        return 0;
    }
}

function defaultSortWithTiebreaks(startingField: NumericField): SortFn<typeof features, TeamStatEntry> {
    return (rowA, rowB) => {
        const pointsWithTiebreakFields: NumericField[] = ['gamesPlayed', 'points', 'wins', 'winPctg', 'pointPctg', 'l10Wins', 'l10GoalDiff', 'l10GoalsFor']
        const startingIndex = pointsWithTiebreakFields.indexOf(startingField)
        if(startingIndex == -1) return 0

        const fieldsWeCareAbout = pointsWithTiebreakFields.slice(startingIndex)
        for(const field of fieldsWeCareAbout) {
            const a = rowA.original[field] ?? -Infinity
            const b = rowB.original[field] ?? -Infinity
            if(a !== b) return (a > b) ? 1 : -1
        }
        return 0;
    }
}

// the last-10 record as wins-losses-(OT losses or ties), normally three numbers. Which of those
// two the third slot holds falls out of the era: pre-1999-2000 seasons have no OT losses, the
// post-lockout shootout era has no ties. `alwaysShowFour` is true for a season where the two ever
// overlapped for any team on any date (only possible 1999-2000 through 2003-04, the seasons where
// both existed) - every row in such a season gets all four numbers, even a row whose own OT losses
// or ties happens to be zero, so a team's format doesn't flip between three and four numbers as
// its last-10 window moves through the season
function formatLastTen({l10Wins, l10Losses, l10OtLosses, l10Ties}: TeamStatEntry, alwaysShowFour: boolean) {
    if (l10Wins == null || l10Losses == null || l10OtLosses == null || l10Ties == null) return null
    const record = alwaysShowFour
        ? `${l10Wins}-${l10Losses}-${l10OtLosses}-${l10Ties}`
        : `${l10Wins}-${l10Losses}-${l10Ties > 0 ? l10Ties : l10OtLosses}`
    return {
        record,
        breakdown: alwaysShowFour ? `${l10Wins}W ${l10Losses}L ${l10OtLosses}OTL ${l10Ties}T` : ''
    }
}

// format percentages (like Win% and Point%) to three decimal places, and strip the inevitable leading-zero
function formatPctg(value: number) {
    return value.toFixed(3).replace(/^0/, '')
}

function buildColumns(alwaysShowFourL10: boolean) {
    return helper.columns([
        helper.display({
            id: 'rowNumber',
            cell: ({table, row}) => table.getRowModel().rows.findIndex((r) => r.id === row.id) + 1,
            meta: {align: 'center', cellClassName: cn(CLASS_TD_CENTER, 'text-row-number pl-1 pr-0'), headerClassName: cn(CLASS_TH_CENTER, 'text-row-number pl-0 pr-0 cursor-default')}
        }),
        helper.accessor('teamName', {
            header: 'Team',
            sortFn: 'alphanumeric',
            sortDescFirst: false,
            // the flex lives on an inner div (a flex <td> stops being a table cell), and the name
            // never wraps, so the auto-layout table sizes this column to the widest logo + name shown
            meta: {align: 'left', cellClassName: 'align-middle'},
            cell: (info) => (
                <div className='flex items-center'>
                    <TeamLogo className='h-12 w-12 shrink-0 align-middle justify-center' logo={info.row.original.logo} logoDark={info.row.original.logoDark} size='2x' alt='logo'/>
                    <p className={cn(CLASS_TD, 'whitespace-nowrap')}>{info.getValue()}</p>
                </div>
            ),
        }),
        helper.accessor('gamesPlayed', {header: 'GP', sortFn: defaultSortWithTiebreaks('gamesPlayed'), meta: {align: 'center', cellClassName: CLASS_TD_CENTER}}),
        helper.accessor('wins', {header: 'Wins', sortFn: defaultSortWithTiebreaks('wins'), meta: {align: 'center', cellClassName: CLASS_TD_CENTER}}),
        helper.accessor('losses', {header: 'Losses', meta: {align: 'center', cellClassName: CLASS_TD_CENTER}}),
        helper.accessor('otLosses', {header: 'OT Losses', meta: {align: 'center', cellClassName: CLASS_TD_CENTER}}),
        helper.accessor('points', {header: 'Points', sortFn: defaultSortWithTiebreaks('points'), meta: {align: 'center', cellClassName: CLASS_TD_CENTER}}),
        helper.accessor('winPctg', {
            header: 'Win%',
            sortFn: defaultSortWithTiebreaks('winPctg'),
            meta: {align: 'center', cellClassName: CLASS_TD_CENTER},
            cell: (info) => {
                return formatPctg(info.getValue())
            }
        }),
        helper.accessor('pointPctg', {
            header: 'Point%',
            sortFn: sortByFields('pointPctg', 'winPctg', 'l10Wins', 'l10GoalDiff', 'l10GoalsFor'),
            meta: {align: 'center', cellClassName: CLASS_TD_CENTER},
            cell: (info) => {
                return formatPctg(info.getValue())
            }
        }),
        helper.accessor('goalsFor', {header: 'Goals For', meta: {align: 'center', cellClassName: CLASS_TD_CENTER}}),
        helper.accessor('goalsAgainst', {header: 'Goals Against', meta: {align: 'center', cellClassName: CLASS_TD_CENTER}}),
        helper.accessor('goalDiff', {
            header: 'Goal Diff',
            meta: {
                align: 'center', cellClassName: CLASS_TD_CENTER
            },
            cell: (info) => renderGoalDiffValue(info.getValue())
        }),
        // sorts on the wins of that record, the one number a "who's hot right now" sort wants
        helper.accessor('l10Wins', {
            header: 'Last 10',
            meta: {align: 'center', cellClassName: CLASS_TD_CENTER},
            cell: (info) => {
                const lastTen = formatLastTen(info.row.original, alwaysShowFourL10)
                return lastTen ? <span title={lastTen.breakdown}>{lastTen.record}</span> : MISSING
            },
        }),
        helper.accessor('l10GoalsFor', {
            header: 'Last 10 GF',
            meta: {align: 'center', cellClassName: CLASS_TD_CENTER},
            cell: (info) => info.getValue() ?? MISSING,
        }),
        helper.accessor('l10GoalsAgainst', {
            header: 'Last 10 GA',
            meta: {align: 'center', cellClassName: CLASS_TD_CENTER},
            cell: (info) => info.getValue() ?? MISSING,
        }),
        helper.accessor('l10GoalDiff', {
            header: 'Last 10 GDiff',
            meta: {align: 'center', cellClassName: CLASS_TD_CENTER},
            cell: (info) => renderGoalDiffValue(info.getValue())
        }),
    ])
}

function renderGoalDiffValue(value?: number|null) {
    const textColor = (value == null) ? '' : (value > 0) ? 'text-gdiff-positive' : (value < 0) ? 'text-gdiff-negative' : ''
    return (
        <span className={cn('inline-block min-w-[4ch] text-right tabular-nums font-semibold', textColor)}>
            {value ?? MISSING}
        </span>)
}

const EMPTY_DATA: TeamStatEntry[] = []

// a standings fetch still running past this is almost certainly the backend farming an uncached
// season from the NHL API (a normal cached fetch returns in well under a second), so we swap the
// table for a "loading uncached data" notice
const SLOW_FETCH_MS = 1500


export default function TeamStandingsTable() {
    const [date, setDate] = useLocalStorageState<Date>('nhlStats.table.date', getYesterday(), {
        serialize: serializeDate,
        deserialize: deserializeDate,
    })
    const [selectedTeams, setSelectedTeams] = useLocalStorageState<string[]>('nhlStats.selectedTeams', [])    // NHL-49: have table, chart, and playoffs all sync to the same teams and season
    const [sorting, setSorting] = useLocalStorageState<SortingState>('nhlStats.table.sorting', [{id: 'points', desc: true}])

    // '' until we've resolved a default; persisted on every change (useLocalStorageState writes back)
    const [season, setSeason] = useLocalStorageState<string>('nhlStats.season', '') // NHL-49: have table, chart, and playoffs all sync to the same teams and season
    const {data: defaultSeasonInfo} = useSeasonInfo()
    const defaultSeason = defaultSeasonInfo ? String(defaultSeasonInfo.seasonId) : ''
    const resolvedSeason = season || defaultSeason
    const {data: selectedSeason} = useSeasonInfo(resolvedSeason || undefined)
    const columns = React.useMemo(
        () => buildColumns(selectedSeason?.l10OtAndTieOverlap ?? false),
        [selectedSeason?.l10OtAndTieOverlap],
    )

    const minDate = selectedSeason ? parseApiDateString(selectedSeason.startDate) : undefined
    let maxDate = selectedSeason ? parseApiDateString(selectedSeason.endDate) : undefined
    if (maxDate) {
        maxDate = limitDateToYesterday(maxDate)
    }

    // when the selected season changes, default the picked date to the end of the new season.
    // clampedSeasonId is persisted (not plain React state) so a page refresh - which remounts this
    // component and would otherwise start clampedSeasonId back at null - doesn't look like a season
    // change and reset the user's picked date; only an actual change of 'nhlStats.season' (which the
    // Table, Chart, and Playoffs pages all share) leaves it mismatched with selectedSeason.seasonId.
    // Adjusted during render (React's recommended way to derive state from a changing value).
    const [clampedSeasonId, setClampedSeasonId] = useLocalStorageState<number | null>('nhlStats.table.clampedSeasonId', null)
    if (selectedSeason && selectedSeason.seasonId !== clampedSeasonId) {
        setClampedSeasonId(selectedSeason.seasonId)
        setDate(maxDate ?? parseApiDateString(selectedSeason.endDate))
    }

    // hold the fetch until the selected season's info has loaded and `date` has been moved into that
    // season above. Until then `date` still belongs to the previous season, and the server (which
    // matches on date AND seasonId) would answer that pair with [] - emptying the table for a beat
    // before the real request landed. keepPreviousData keeps the old rows up while we wait.
    const seasonReady = selectedSeason !== undefined && String(selectedSeason.seasonId) === resolvedSeason
    const {data: teamStats, isPending, isFetching, error} = useTeamStats(date, date, resolvedSeason || undefined, {enabled: seasonReady})

    // flip on once a fetch has been running longer than SLOW_FETCH_MS; reset the moment fetching
    // stops (adjust-state-during-render, so no synchronous setState inside an effect)
    const [fetchIsSlow, setFetchIsSlow] = React.useState(false)
    const [slowTrackedFetching, setSlowTrackedFetching] = React.useState(isFetching)
    if (slowTrackedFetching !== isFetching) {
        setSlowTrackedFetching(isFetching)
        if (!isFetching) {
            setFetchIsSlow(false)
        }
    }
    React.useEffect(() => {
        if (!isFetching) return
        const timer = window.setTimeout(() => setFetchIsSlow(true), SLOW_FETCH_MS)
        return () => window.clearTimeout(timer)
    }, [isFetching])

    // this method filters the team stats down to the teams currently selected in the TeamChooser;
    // an empty selection is handled separately, in `tableBody`, before this is ever used
    const filteredTeamStats = (teamStats ?? EMPTY_DATA).filter((teamStat) =>
        selectedTeams.includes(teamStat.teamAbbrev)
    )

    const table = useTable({
        features,
        columns,
        data: filteredTeamStats,
        // the table shows a single day, so the team name alone is unique. Leaving the date out keeps
        // each row (and its logo <img>) mounted across date and season changes instead of rebuilding
        // the whole body every time
        getRowId: (row) => row.teamName,
        state: {sorting},
        onSortingChange: setSorting,
        sortDescFirst: true,
        enableMultiSort: false,
        enableSortingRemoval: false,
    })

    // the table body alone reflects loading/error/selection state; the controls above it stay
    // mounted regardless, so TeamChooser never remounts (and loses its committed selection) on refetch
    let tableBody: React.ReactNode
    if (selectedTeams.length === 0) {
        tableBody = <tr>
            <td colSpan={columns.length} className='p-4 text-center'>No teams selected</td>
        </tr>
    } else if (fetchIsSlow) {
        tableBody = <tr>
            <td colSpan={columns.length} className='p-4 text-center'>Loading uncached data...</td>
        </tr>
    } else if (isPending) {
        tableBody = <tr>
            <td colSpan={columns.length} className='p-4 text-center'>Loading...</td>
        </tr>
    } else if (error) {
        tableBody = <tr>
            <td colSpan={columns.length} className='p-4 text-center'>An error occurred: {error.message}</td>
        </tr>
    } else {
        tableBody = table.getRowModel().rows.map((row) => (
            <tr key={row.id} className='p-0 transition-colors hover:bg-muted data-[state=selected]:bg-muted'>
                {row.getAllCells().map((cell) => (
                    <td key={cell.id} className={cn('cursor-default', cell.column.columnDef.meta?.cellClassName ?? CLASS_TD,
                        cell.column.getIsSorted() && 'bg-(--table-sorted-bg)')}>
                        <table.FlexRender cell={cell}/>
                    </td>
                ))}
            </tr>
        ))
    }

    return (
        <div className='h-full flex flex-col'>
            <div className='top-controls-container shrink-0 w-full flex flex-row items-center gap-4 py-2 px-4'>
                <SeasonSelect value={resolvedSeason} onChange={setSeason} showLabel={false}/>
                <div className='flex justify-start items-center'>
                    <DatePickerWithNav id='date-picker' date={date} setDate={setDate} tooltip='Date' minDate={minDate} maxDate={maxDate}/>
                </div>
                <div className='flex justify-start'>
                    <TeamChooser season={resolvedSeason} selected={selectedTeams} onChange={setSelectedTeams}/>
                </div>
            </div>
            <div className='main-table-container border rounded-lg overflow-hidden mx-4 flex-1 min-h-0 flex flex-col '>
                <div className='inner-table-container relative w-full overflow-auto flex-1 min-h-0'>
                    <table className='w-full caption-bottom text-sm'>
                        <thead>
                        {table.getHeaderGroups().map((headerGroup) => (
                            <tr key={headerGroup.id} className='transition-colors data-[state=selected]:bg-muted'>
                                {headerGroup.headers.map((header) => (
                                    <th
                                        key={header.id}
                                        className={cn(header.column.columnDef.meta?.align === 'left' ? CLASS_TH_LEFT : CLASS_TH_CENTER,
                                            header.column.columnDef.meta?.headerClassName,
                                            'shadow-[inset_0_-1px_0_var(--table-border)] sticky top-0 z-10 bg-(--table-header-bg)',
                                            header.column.getIsSorted() && 'bg-(--table-header-sorted-bg)')}
                                        onClick={header.column.getToggleSortingHandler()}
                                    >
                                        {!header.isPlaceholder && <table.FlexRender header={header}/>}
                                        {header.column.getIsSorted() === 'asc' ? ' ▲' : header.column.getIsSorted() === 'desc' ? ' ▼' : null}
                                    </th>
                                ))}
                            </tr>
                        ))}
                        </thead>
                        <tbody>
                        {tableBody}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    )
}
