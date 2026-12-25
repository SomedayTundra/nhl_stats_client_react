'use client'

import * as React from 'react'
import {createPortal} from 'react-dom'
import 'react-calendar/dist/Calendar.css'
import {CartesianGrid, Dot, Line, LineChart, XAxis, YAxis} from 'recharts'
import {Card, CardContent} from './ui/card'
import nhlShield from '@/assets/nhl_logo.png'
import {type ChartConfig, ChartContainer, ChartTooltip} from './ui/chart'

import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from './ui/select'
import {ArrowRightLeftIcon, EllipsisIcon, LockIcon} from 'lucide-react'
import {addDays, differenceInCalendarDays, subDays} from 'date-fns'
import {Popover, PopoverAnchor, PopoverContent, PopoverTrigger} from '@/components/ui/popover'
import DatePickerWithNav from '@/components/DatePickerWithNav.tsx'
import {SeasonSelect} from '@/components/SeasonSelect.tsx'
import TeamChooser from '@/components/TeamChooser.tsx'
import {Button} from '@/components/ui/button'
import {Switch} from '@/components/ui/switch'
import {Field} from '@/components/ui/field.tsx'
import {Separator} from '@/components/ui/separator'
import {Tooltip, TooltipContent, TooltipTrigger} from '@/components/ui/tooltip'
import {deserializeDate, formatApiDateForDisplay, formatDateForApi, limitDateToYesterday, parseApiDateString, serializeDate} from '@/lib/date.ts'
import {cn} from '@/lib/utils'
import {useLocalStorageState} from '@/lib/useLocalStorageState.ts'
import {type SelectTooltip, useSelectTooltip} from '@/lib/useSelectTooltip.ts'
import {useSeasonInfo} from '@/hooks/useSeasonInfo.ts'
import {useTeamStats} from '@/hooks/useTeamStats.ts'
import {getTeamLogoUrl, themedLogoFilename} from '@/lib/teamLogo.ts'
import {useTheme} from '@somedaytundra/theme'
import {type DateRange, fittedLockedDays, lockedRangeFrom, lockedRangeTo, rangeAfterFromMove, rangeAfterToMove} from '@/lib/dateRange.ts'
import {useNavigate} from '@tanstack/react-router'
import {STAT_SELECTOR_TIP, StatSelector} from '@/components/StatSelector.tsx'
import type {TeamStatEntry} from '@/lib/teamStats.ts'
import {chartStatValue, gameDayEntries, isStatType, leagueAverageByDate, rangeStartByTeam, showStatAsPercent, statToLabel, type StatType} from '@/lib/stat.ts'

const lineTypes = [
    'basis', 'bump', 'linear', 'monotone', 'natural', 'step',
] as const

// used to size the line-type select control to exactly fit its longest choice, whichever one that is
const longestLineTypeName = lineTypes.reduce((longestLineTypeNameSoFar, lineTypeName) => (lineTypeName.length > longestLineTypeNameSoFar.length ? lineTypeName : longestLineTypeNameSoFar), '')

// a single wheel flick (especially on a trackpad) fires a burst of events; only step one entry
// per this window so one gesture doesn't skip across several line types
const WHEEL_STEP_COOLDOWN_MS = 120

// the line-type trigger holds a chevron (size-4) plus the gap-2 before it on top of the measured text
const SELECT_CHEVRON_ALLOWANCE_PX = 24

type LineType = typeof lineTypes[number]

function isLineType(value: string): value is LineType {
    return (lineTypes as readonly string[]).includes(value)
}

// which icon the docked sidebar draws to the left of each team's abbreviation - a small color
// swatch (the original look) or that team's own logo, toggled via the control at the bottom of
// the sidebar
const sidebarIconModes = ['swatch', 'logo'] as const
type SidebarIconMode = typeof sidebarIconModes[number]

function isSidebarIconMode(value: string): value is SidebarIconMode {
    return (sidebarIconModes as readonly string[]).includes(value)
}

// size (in px) of the team logo rendered at the end of each line, adjustable via the "Logos"
// control in the docked tooltip panel
const MIN_LOGO_SIZE = 32
const MAX_LOGO_SIZE = 64
const LOGO_SIZE_STEP = 8
const DEFAULT_LOGO_SIZE = 48

// how long (ms) the lines take to animate to new data, chosen in the "More" menu (Recharts' own
// default is 1500)
const animationDurations = [250, 500, 1000, 1500] as const
type AnimationDuration = typeof animationDurations[number]
const DEFAULT_ANIMATION_DURATION: AnimationDuration = 1000

function isAnimationDuration(value: unknown): value is AnimationDuration {
    return (animationDurations as readonly unknown[]).includes(value)
}

// the plot area's left edge is the chart's left margin plus the y-axis's width (Recharts' default,
// set explicitly so this stays true); a row of tied hover logos that would start left of it is
// laid out rightward instead
const CHART_MARGIN_LEFT = 24
const Y_AXIS_WIDTH = 60
const PLOT_LEFT = CHART_MARGIN_LEFT + Y_AXIS_WIDTH

// each team's line color comes from the backend (chartLineColor, measured from that season's
// logo; chartLineColorDark on Aurora, when the backend has one). This is a safety net only, for a backend that predates that field or a team it hasn't
// colored yet
const randomColorCache = new Map<string, string>()

function randomColorForTeam(abbrev: string): string {
    let color = randomColorCache.get(abbrev)
    if (!color) {
        const hue = Math.floor(Math.random() * 360)
        color = `hsl(${hue}, 70%, 50%)`
        randomColorCache.set(abbrev, color)
    }
    return color
}

type ChartTooltipPayloadItem = {
    dataKey?: string | number
    value?: number | string
    color?: string
    name?: string | number
}

// pads a point total's string form out to 3 characters so 1- and 2-digit totals right-align
// under 3-digit ones in the docked sidebar below. U+2007 (figure space) rather than a plain
// space or '0': it's a space character reserved to be digit-width, so it pads cleanly even if
// --mono's webfont fails to load and a proportional fallback takes over
const POINTS_PAD_CHAR = ' '

function formatPaddedPoints(value: number | string | undefined): string {
    return value === undefined ? '' : String(value).padStart(3, POINTS_PAD_CHAR)
}

// NHL-99: the league average's tally has a decimal place (36.8) where the teams' are whole, so while it's in the
// sidebar every whole number gets this much room on its right instead of a ".0", which scoots it left until its ones
// digit lines up with the average's: one character for the point and one for the tenths, exact in the monospaced font.
// Padding rather than trailing blank characters, which a browser may collapse at the end of a line
const DECIMAL_ROOM_CLASS = 'pr-[2ch]'

// the league average's tally to one decimal place, or whole (and then given DECIMAL_ROOM_CLASS like the teams') when
// it rounds to a whole number
function formatLeagueAverageTally(value: number | string | undefined): { text: string, whole: boolean } {
    if (typeof value !== 'number') {
        return {text: '', whole: false}
    }
    const rounded = Math.round(value * 10) / 10
    // String() rather than toFixed(): it writes -0 as "0"
    return Number.isInteger(rounded)
        ? {text: formatPaddedPoints(String(rounded)), whole: true}
        : {text: rounded.toFixed(1).padStart(5, POINTS_PAD_CHAR), whole: false}
}

// format percentages (like Win% and Point%) to three decimal places, and strip the inevitable leading-zero
function formatPercent(value: number | string | undefined): string {
    return (typeof value === 'number') ? value.toFixed(3).replace(/^0/, '') : ''
}


// NHL-124: what the chart plots. 'season' is each team's season-to-date stat on each day; 'range'
// counts only the games since the range's first day (see statOverRange), so every line starts at zero
const chartModes = ['range', 'season'] as const
type ChartMode = typeof chartModes[number]

function isChartMode(value: string): value is ChartMode {
    return (chartModes as readonly string[]).includes(value)
}

const CHART_MODE_OPTIONS: { mode: ChartMode, label: string, tooltip: string }[] = [
    {mode: 'range', label: 'Range', tooltip: 'Count only the games in the date range: every team starts at zero on the From date'},
    {mode: 'season', label: 'Season', tooltip: 'Show each team\'s season totals'},
]

// NHL-113: the toolbar is always one row. As room runs out it steps through these layouts, each
// giving up a little more than the one before, and uses the first that fits: the Range/Season
// switch's place goes to wings for the date range's nav buttons (hidden under each date, sliding
// out on hover - see DatePickerWithNav), then the switch folds into the "More" menu, and last the
// stat picker joins it too.
//
// NHL-92: the logo size and the sidebar's swatches/logos choice live in the "More" menu for good,
// below whatever else has folded into it, so the menu is always there. NHL-124: so do the line
// type and Show dots. NHL-132: and the animation speed. NHL-82: and Game days only, just above Show dots. NHL-99: and
// the league-average toggle, between Show dots and Logo size.
//
// NHL-133: right-clicking the chart opens the same menu at the pointer, always with every row (see
// handleChartContextMenu).
type InlineRow = 'stat' | 'mode'
type MenuRow = InlineRow | 'lineType' | 'gameDays' | 'dots' | 'average' | 'logoSize' | 'iconMode' | 'animation'
// every row the menu can hold, in its order; the inline ones are there only while folded
const MENU_ROW_ORDER: MenuRow[] = ['stat', 'mode', 'lineType', 'gameDays', 'dots', 'average', 'logoSize', 'iconMode', 'animation']
// the menu draws a rule above this row, splitting how the lines are drawn from the rest
const MENU_RULE_BEFORE: MenuRow = 'logoSize'
type ToolbarLayout = { dates: 'full' | 'wings', inline: InlineRow[] }
const TOOLBAR_LAYOUTS: ToolbarLayout[] = [
    {dates: 'full', inline: ['stat', 'mode']},
    {dates: 'wings', inline: ['stat', 'mode']},
    {dates: 'wings', inline: ['stat']},
    {dates: 'wings', inline: []},
]

// the menu's rows for a layout: every row but the controls that layout shows inline
function menuRows(layout: ToolbarLayout): MenuRow[] {
    return MENU_ROW_ORDER.filter((row) => !(layout.inline as MenuRow[]).includes(row))
}

// NHL-99: the league-average line's data key (no team's abbreviation), and its name in the sidebar
const LEAGUE_AVERAGE_KEY = 'leagueAverage'
const LEAGUE_AVERAGE_NAME = 'AVG'
const LEAGUE_AVERAGE_TIP = 'Show the league average as a faint line: every team\'s value of the same stat, averaged, on each day'
// wide and faint, so it reads as a band behind the team lines rather than another team; its color is a CSS variable
// with a value for each theme (index.css)
const LEAGUE_AVERAGE_STROKE_WIDTH = 10
const LEAGUE_AVERAGE_COLOR = 'var(--chart-league-average)'

// NHL-82: with "Game days only" on, each team's line has a point only on the days it played (see gameDayEntries), and
// runs straight from one game to the next, rather than lying flat across the days between
const GAME_DAYS_ONLY_TIP = 'Plot each team only on the days it played, so its line runs from game to game instead of lying flat between them'

// each "More" menu row's tooltip: the same one the control shows inline, where it has one ("Show
// dots" has none, and the Range/Season switch's two buttons carry their own). The logo size and
// swatches/logos choice are menu-only now (NHL-92) but keep the tips they had inline, the latter
// reworded for the two-button control that replaces the toggle.
const MENU_ROW_TIPS: Record<MenuRow, string | undefined> = {
    stat: STAT_SELECTOR_TIP,
    mode: undefined,
    average: LEAGUE_AVERAGE_TIP,
    lineType: 'Line Type',
    dots: undefined,
    gameDays: GAME_DAYS_ONLY_TIP,
    logoSize: 'Adjust the size of team logos on the chart (CTRL+MOUSEWHEEL over chart)',
    iconMode: 'Choose between team swatches and team logos in the sidebar',
    animation: 'How long the lines take to move to new data, in milliseconds',
}

// rough natural widths (px) of each toolbar item, used until it has been on screen and measured
const ESTIMATED_ITEM_WIDTHS: Record<string, number> = {
    season: 145, 'dates:full': 643, 'dates:wings': 319,
    teams: 155, stat: 160, mode: 175, more: 41,
}
// slack so a rounding pixel or two never tips the last item into overlapping the edge
const TOOLBAR_FIT_SLACK_PX = 8

function toolbarLayoutWidth(layout: ToolbarLayout, widths: Record<string, number>, gap: number): number {
    const keys = ['season', `dates:${layout.dates}`, 'teams', ...layout.inline, 'more']
    return keys.reduce((sum, key) => sum + (widths[key] ?? 0), 0) + gap * (keys.length - 1) + TOOLBAR_FIT_SLACK_PX
}

// A "More" menu row's tooltip sits outside the menu, to its left, with its arrow pointing right at
// the middle of the row. The rows span the menu's full width, so a tooltip placed left of a row
// starts at the menu's own edge. When there isn't room for it between the window's left edge and
// the menu, it isn't shown at all (rather than flipping over the menu or being cut off).
const MENU_TIP_GAP_PX = 4
// clearance for the tooltip's arrow, plus a little margin from the window's edge
const MENU_TIP_EDGE_ALLOWANCE_PX = 12
// matches TooltipContent's own padding and type, plus the max width given to menu tooltips below
const MENU_TIP_CLASSES = 'px-3 py-1.5 text-xs text-balance max-w-xs'

function menuTipFits(menu: HTMLElement, tip: string): boolean {
    const probe = document.createElement('div')
    probe.className = `${MENU_TIP_CLASSES} fixed left-0 top-0 invisible w-fit`
    probe.textContent = tip
    document.body.appendChild(probe)
    const tipWidth = probe.getBoundingClientRect().width
    probe.remove()
    return menu.getBoundingClientRect().left >= tipWidth + MENU_TIP_GAP_PX + MENU_TIP_EDGE_ALLOWANCE_PX
}

type MenuRowTooltipProps = {
    tip: string | undefined
    // the menu's popover content, whose left edge the tooltip must fit beside
    menu: HTMLElement | null
    // for a row holding a <Select>: the select's tooltip state (see useSelectTooltip), so the row's tooltip hides
    // while the list is open and isn't reopened as the list closes and hands focus back to the select (NHL-121)
    selectTooltip?: SelectTooltip
    children: React.ReactElement
}

// React bubbles events out of a portal along the component tree, so a row's portalled <Select> list reaches the row's
// tooltip trigger as if the pointer or focus were on the row itself, and would keep reopening its tooltip. Marking
// those events handled makes the trigger skip its own open handling for them (Radix checks defaultPrevented). Only
// the events that open the tooltip are filtered; the ones that close it can go through.
function ignoreEventsFromOutside(event: React.SyntheticEvent) {
    if (!event.currentTarget.contains(event.target as Node)) {
        event.preventDefault()
    }
}

function MenuRowTooltip({tip, menu, selectTooltip, children}: MenuRowTooltipProps) {
    const [ownOpen, setOwnOpen] = React.useState(false)
    if (tip === undefined) {
        return children
    }
    const open = selectTooltip?.tooltipProps.open ?? ownOpen
    const setOpen = selectTooltip?.tooltipProps.onOpenChange ?? setOwnOpen
    return (
        <Tooltip open={open} onOpenChange={(next) => setOpen(next && menu !== null && menuTipFits(menu, tip))}>
            <TooltipTrigger asChild onPointerMove={ignoreEventsFromOutside} onFocus={ignoreEventsFromOutside}>{children}</TooltipTrigger>
            {/* avoidCollisions off: it's left of the menu or nowhere (menuTipFits decides which) */}
            <TooltipContent side='left' sideOffset={MENU_TIP_GAP_PX} avoidCollisions={false} className={MENU_TIP_CLASSES}>
                {tip}
            </TooltipContent>
        </Tooltip>
    )
}

// wings open over their neighbors, so the "from" picker's left wing needs room before the window's
// left edge and the "to" picker's right wing before its right edge. If either would be cut off,
// neither picker opens its wings. A wing is laid out even while folded, so its width can be read at
// any time; each picker's group box is just its date button (the wings are absolutely positioned).
function dateWingsFitWindow(root: HTMLElement): boolean {
    const groups = root.querySelectorAll<HTMLElement>('[data-wings-group]')
    if (groups.length !== 2) {
        return true
    }
    const [fromGroup, toGroup] = groups
    const leftWing = fromGroup.querySelector<HTMLElement>('[data-wing="before"]')
    const rightWing = toGroup.querySelector<HTMLElement>('[data-wing="after"]')
    if (leftWing === null || rightWing === null) {
        return true
    }
    return fromGroup.getBoundingClientRect().left - leftWing.offsetWidth >= 0
        && toGroup.getBoundingClientRect().right + rightWing.offsetWidth <= document.documentElement.clientWidth
}

// NHL-124: two buttons that act as one control, styled like the Playoffs page's Bracket/Wildcard
// switch, and like it flipping once per mousewheel gesture: events closer together than this count
// as one gesture, measured from the gesture's previous event (not its previous flip), so one long
// swipe doesn't bounce back and forth
const MODE_WHEEL_GESTURE_GAP_MS = 120

function ChartModeSwitch({mode, onChange}: { mode: ChartMode, onChange: (mode: ChartMode) => void }) {
    // its own element and listener, so it works the same inline and in the "More" menu
    const groupRef = React.useRef<HTMLDivElement | null>(null)
    const modeRef = React.useRef(mode)
    const onChangeRef = React.useRef(onChange)
    const lastWheelAtRef = React.useRef(-Infinity)
    React.useEffect(() => {
        modeRef.current = mode
        onChangeRef.current = onChange
    })

    // native, non-passive wheel listener: React's synthetic onWheel is passive, so it can't
    // preventDefault the page scroll. Either direction flips to the other mode
    React.useEffect(() => {
        const group = groupRef.current
        if (group === null) {
            return
        }
        const handleWheel = (event: WheelEvent) => {
            if (Math.abs(event.deltaY) < 1) {
                return
            }
            event.preventDefault()
            const continuesGesture = event.timeStamp - lastWheelAtRef.current < MODE_WHEEL_GESTURE_GAP_MS
            lastWheelAtRef.current = event.timeStamp
            if (!continuesGesture) {
                onChangeRef.current(modeRef.current === 'range' ? 'season' : 'range')
            }
        }
        group.addEventListener('wheel', handleWheel, {passive: false})
        return () => group.removeEventListener('wheel', handleWheel)
    }, [])

    return (
        <div ref={groupRef} role='group' aria-label='Chart values' className='inline-flex rounded-md border border-neutral-800 dark:border-input overflow-hidden shrink-0'>
            {CHART_MODE_OPTIONS.map(({mode: option, label, tooltip}) => (
                <Tooltip key={option}>
                    <TooltipTrigger asChild>
                        <button
                            type='button'
                            aria-pressed={mode === option}
                            onClick={() => onChange(option)}
                            className={cn(
                                'h-9 px-4 text-sm font-medium select-none not-first:border-l border-neutral-800 dark:border-input',
                                mode === option
                                    ? 'bg-st-accent text-st-accent-ink'
                                    : 'hover:bg-accent hover:text-accent-foreground',
                            )}
                        >
                            {label}
                        </button>
                    </TooltipTrigger>
                    <TooltipContent side='top' className='max-w-xs text-balance'>{tooltip}</TooltipContent>
                </Tooltip>
            ))}
        </div>
    )
}

type DockedTooltipPanelProps = {
    payload: ChartTooltipPayloadItem[] | null
    label?: string
    scrollContainerRef: React.RefObject<HTMLDivElement | null>
    teamLogoByAbbrev: Map<string, string>
    sidebarIconMode: SidebarIconMode,
    statType: StatType
    title: string
}

// docked along the chart's right edge instead of following the cursor, stretched to the chart's
// full height; rows always start at the top and stack downward in a single column (the panel's
// own height/scroll - not a fixed row/column grid - is what keeps a full 32-team list readable).
// the swatch/logo toggle that used to live pinned to the bottom of this panel now lives in the
// chart's top toolbar instead (see the right-justified control cluster there) - this component
// only reads sidebarIconMode to decide what each row draws
function DockedTooltipPanel({payload, label, scrollContainerRef, teamLogoByAbbrev, sidebarIconMode, statType, title}: DockedTooltipPanelProps) {
    const sorted = payload ? [...payload].sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0)) : null
    // NHL-99: whether the teams' whole tallies make room for the average's decimal place (see DECIMAL_ROOM_CLASS)
    const leagueAverageListed = sorted?.some((item) => item.dataKey === LEAGUE_AVERAGE_KEY) ?? false

    return (
        <div className='h-full w-36 shrink-0 border-l flex flex-col text-xs'>
            {/* pinned above the scroll area, so only the rows scroll. The chart's title lives here
                rather than in a card header, which cost the chart too much height */}
            <div className='shrink-0 border-b px-3 py-2 text-sm'>
                <div className='font-bold text-center'>{title}</div>
                {sorted && sorted.length > 0 && label && (
                    <div className='mt-1 font-medium'>{formatApiDateForDisplay(label)}</div>
                )}
            </div>
            <div ref={scrollContainerRef} className='flex-1 min-h-0 overflow-y-auto px-3 py-2'>
                {sorted && sorted.length > 0 ? (
                    <div className='flex flex-col'>
                        {sorted.map((item) => {
                            const abbrev = String(item.name ?? item.dataKey ?? '')
                            const logoFilename = teamLogoByAbbrev.get(abbrev)
                            // NHL-99: the league average (when shown) takes its place among the teams, its row filled
                            // with its line's color, and a tally to one decimal place. Its icon is the NHL shield. In
                            // logo mode it sits in a crest's 32px box, as tall as a crest's artwork (which fills only
                            // about 62% of its image); in swatch mode it's as tall as the text (a swatch's size would
                            // make it unreadable), so the row keeps its height
                            const isLeagueAverage = item.dataKey === LEAGUE_AVERAGE_KEY
                            let value: string
                            // a whole tally listed alongside the average's decimal one
                            let roomForDecimal = false
                            if (showStatAsPercent(statType)) {
                                value = formatPercent(item.value)
                            } else if (isLeagueAverage) {
                                const tally = formatLeagueAverageTally(item.value)
                                value = tally.text
                                roomForDecimal = tally.whole
                            } else {
                                value = formatPaddedPoints(item.value)
                                roomForDecimal = leagueAverageListed
                            }
                            return (
                                <div
                                    key={item.dataKey}
                                    // the fill reaches a little past the text on each side, so the row reads as a band
                                    className={cn('flex items-center gap-1.5 whitespace-nowrap py-0.5 [font-family:var(--mono)] tabular-nums', isLeagueAverage && '-mx-1 rounded-sm px-1')}
                                    style={isLeagueAverage ? {backgroundColor: LEAGUE_AVERAGE_COLOR} : undefined}
                                >
                                    {/* height-only (no fixed width): the source crests aren't
                                        square, so pinning both dimensions would letterbox the
                                        visible mark down well under this height */}
                                    {isLeagueAverage && sidebarIconMode === 'logo' ? (
                                        <span className='flex size-8 shrink-0 items-center justify-center'>
                                            <img src={nhlShield} alt='' className='h-5 w-auto'/>
                                        </span>
                                    ) : isLeagueAverage ? (
                                        <img src={nhlShield} alt='' className='h-4 w-auto shrink-0'/>
                                    ) : sidebarIconMode === 'logo' && logoFilename ? (
                                        <img src={getTeamLogoUrl(logoFilename, '1x')} alt='' className='h-8 w-auto shrink-0'/>
                                    ) : (
                                        <span className='inline-block size-2 shrink-0 rounded-[2px]' style={{backgroundColor: item.color}}/>
                                    )}
                                    <span>{abbrev}</span>
                                    <span className={cn('ml-auto', roomForDecimal && DECIMAL_ROOM_CLASS)}>{value}</span>
                                </div>
                            )
                        })}
                    </div>
                ) : (
                    <p className='text-muted-foreground'>Hover the chart to see values</p>
                )}
            </div>
        </div>
    )
}

export default function TeamStandingsChart() {
    const navigate = useNavigate()

    const [lineType, setLineType] = useLocalStorageState<LineType>('nhlStats.chart.lineType', 'monotone', {
        deserialize: (raw) => {
            const parsed = JSON.parse(raw)
            return isLineType(parsed) ? parsed : 'monotone'
        },
    })

    const [statName, setStatType] = useLocalStorageState<StatType>('nhlStats.chart.statType', 'points', {
        deserialize: (raw) => {
            const parsed = JSON.parse(raw)
            return isStatType(parsed) ? parsed : 'points'
        }
    })

    const [chartMode, setChartMode] = useLocalStorageState<ChartMode>('nhlStats.chart.mode', 'range', {
        deserialize: (raw) => {
            const parsed = JSON.parse(raw)
            return isChartMode(parsed) ? parsed : 'range'
        },
    })

    const [showDots, setShowDots] = useLocalStorageState<boolean>('nhlStats.chart.showDots', false)
    const [gameDaysOnly, setGameDaysOnly] = useLocalStorageState<boolean>('nhlStats.chart.gameDaysOnly', true)
    const [showLeagueAverage, setShowLeagueAverage] = useLocalStorageState<boolean>('nhlStats.chart.showLeagueAverage', true)
    // the chart's logos use the dark-background crests on Aurora
    const darkTheme = useTheme().theme === 'aurora'
    const [logoSize, setLogoSize] = useLocalStorageState<number>('nhlStats.chart.logoSize', DEFAULT_LOGO_SIZE)
    const [sidebarIconMode, setSidebarIconMode] = useLocalStorageState<SidebarIconMode>('nhlStats.chart.sidebarIconMode', 'swatch', {
        deserialize: (raw) => {
            const parsed = JSON.parse(raw)
            return isSidebarIconMode(parsed) ? parsed : 'swatch'
        },
    })
    const [animationDuration, setAnimationDuration] = useLocalStorageState<AnimationDuration>('nhlStats.chart.animationDuration', DEFAULT_ANIMATION_DURATION, {
        deserialize: (raw) => {
            const parsed = JSON.parse(raw)
            return isAnimationDuration(parsed) ? parsed : DEFAULT_ANIMATION_DURATION
        },
    })
    const [selectedTeams, setSelectedTeams] = useLocalStorageState<string[]>('nhlStats.selectedTeams', [])  // NHL-49: have table, chart, and playoffs all sync to the same teams and season
    const [fromDate, setFromDate] = useLocalStorageState<Date>('nhlStats.chart.dateRange.from', new Date('2025-10-08'), {
        serialize: serializeDate,
        deserialize: deserializeDate,
    })
    const [toDate, setToDate] = useLocalStorageState<Date>('nhlStats.chart.dateRange.to', new Date('2026-04-18'), {
        serialize: serializeDate,
        deserialize: deserializeDate,
    })
    // the locked time window's width in days, or null while it's unlocked. Kept as its own number
    // (not re-read from from/to) so a window squeezed by a short season grows back once there's room
    const [lockedDays, setLockedDays] = useLocalStorageState<number | null>('nhlStats.chart.dateRange.lockedDays', null, {
        deserialize: (raw) => {
            const parsed = JSON.parse(raw)
            return Number.isInteger(parsed) && parsed > 0 ? parsed : null
        },
    })

    // double-click jumps us the the clicked-upon date in the Table
    const [, setTableDate] = useLocalStorageState<Date>('nhlStats.table.date', new Date(), {
        serialize: serializeDate,
        deserialize: deserializeDate,
    })
    const [, setClampedTableSeasonId] = useLocalStorageState<number | null>('nhlStats.table.clampedSeasonId', null)

    // '' until we've resolved a default; persisted on every change (useLocalStorageState writes back)
    const [season, setSeason] = useLocalStorageState<string>('nhlStats.season', '') // NHL-49: have table, chart, and playoffs all sync to the same teams and season
    const {data: defaultSeasonInfo} = useSeasonInfo()
    const defaultSeason = defaultSeasonInfo ? String(defaultSeasonInfo.seasonId) : ''
    const resolvedSeason = season || defaultSeason
    const {data: selectedSeason} = useSeasonInfo(resolvedSeason || undefined)

    const minDate = selectedSeason ? parseApiDateString(selectedSeason.startDate) : undefined
    // clamp maxDate to yesterday for a season in progress - there's no data yet for the dates between
    // tomorrow and the season's real endDate, so there's no point offering those days in the picker
    let maxDate = selectedSeason ? parseApiDateString(selectedSeason.endDate) : undefined
    if (maxDate) {
        maxDate = limitDateToYesterday(maxDate)
    }

    // sizes the line-type select to exactly fit its longest choice (currently "monotone") rather than some
    // guessed-at width; the sizer carries the trigger's own px-3, so the measured width already
    // includes horizontal padding (the chevron is added separately, see LINE_TYPE_CHEVRON_ALLOWANCE_PX).
    // Re-measures via ResizeObserver in case the webfont loads late.
    const lineTypeSizerRef = React.useRef<HTMLSpanElement | null>(null)
    const [lineTypeInputWidth, setLineTypeInputWidth] = React.useState<number | undefined>(undefined)
    React.useLayoutEffect(() => {
        const sizer = lineTypeSizerRef.current
        if (sizer === null) {
            return
        }
        const measure = () => setLineTypeInputWidth(sizer.getBoundingClientRect().width)
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(sizer)
        return () => observer.disconnect()
    }, [])

    // mouse wheel over the (closed) line-type select steps through lineTypes, mirroring
    // SeasonSelect/EraSelect. Latest-value refs so the native listener can be bound once instead of
    // re-subscribed on every step (setLineType is React-stable, so it needs no ref).
    const lineTypeOpenRef = React.useRef(false)
    const lineTypeRef = React.useRef(lineType)
    const lineTypeLastStepAtRef = React.useRef(0)
    React.useEffect(() => {
        lineTypeRef.current = lineType
    })

    // native, non-passive wheel listener: React's synthetic onWheel is passive so it can't
    // preventDefault the page scroll. Acts only while the dropdown is closed and the pointer is
    // over the control - wheel down picks the next entry in the list, wheel up the previous.
    //
    // A callback ref that returns its own cleanup (React 19), so the listener attaches each time a menu
    // mounts the select. It's per node rather than one node held in state because the select can be
    // mounted twice at once: right-clicking the chart while the "More" menu is open opens the
    // right-click menu (NHL-133) as the "More" menu fades out, and each copy needs its own listener.
    const lineTypeWheelRef = React.useCallback((wrapper: HTMLDivElement | null) => {
        if (wrapper === null) {
            return
        }

        const handleWheel = (event: WheelEvent) => {
            if (lineTypeOpenRef.current || Math.abs(event.deltaY) < 1) {
                return
            }
            event.preventDefault()

            if (event.timeStamp - lineTypeLastStepAtRef.current < WHEEL_STEP_COOLDOWN_MS) {
                return
            }

            const currentIndex = lineTypes.indexOf(lineTypeRef.current)
            if (currentIndex === -1) {
                return
            }
            const step = event.deltaY > 0 ? 1 : -1
            const nextIndex = Math.min(Math.max(currentIndex + step, 0), lineTypes.length - 1)
            if (nextIndex !== currentIndex) {
                lineTypeLastStepAtRef.current = event.timeStamp
                setLineType(lineTypes[nextIndex])
            }
        }

        wrapper.addEventListener('wheel', handleWheel, {passive: false})
        return () => wrapper.removeEventListener('wheel', handleWheel)
    }, [setLineType])

    // the line-type select's tooltip state (NHL-121), which drives its row's tooltip in the "More" menu (the only place
    // it lives, NHL-124, besides the right-click menu, NHL-133). The stat select inline keeps its own; in a menu it
    // drives its row's, below. Both menus share these: only one is ever open.
    const lineTypeTooltip = useSelectTooltip()
    const statMenuTooltip = useSelectTooltip()

    // mouse wheel over the (closed) logo-size control steps it up/down, mirroring the line-type
    // combo's wheel support just above. Wheel down shrinks the logos (the common "scroll down =
    // zoom out" convention), wheel up grows them; setLogoSize's functional updater already clamps
    // at MIN/MAX_LOGO_SIZE, so the handler doesn't need to duplicate that.
    //
    // a callback ref with its own cleanup, like the line-type one above and for the same reason: the
    // control lives in both the "More" menu and the right-click menu, and both can be mounted at once
    const logoSizeLastStepAtRef = React.useRef(0)
    const logoSizeWheelRef = React.useCallback((controls: HTMLDivElement | null) => {
        if (controls === null) {
            return
        }

        const handleWheel = (event: WheelEvent) => {
            if (Math.abs(event.deltaY) < 1) {
                return
            }
            event.preventDefault()

            if (event.timeStamp - logoSizeLastStepAtRef.current < WHEEL_STEP_COOLDOWN_MS) {
                return
            }
            logoSizeLastStepAtRef.current = event.timeStamp

            if (event.deltaY > 0) {
                setLogoSize((current) => Math.max(MIN_LOGO_SIZE, current - LOGO_SIZE_STEP))
            } else {
                setLogoSize((current) => Math.min(MAX_LOGO_SIZE, current + LOGO_SIZE_STEP))
            }
        }

        controls.addEventListener('wheel', handleWheel, {passive: false})
        return () => controls.removeEventListener('wheel', handleWheel)
    }, [setLogoSize])

    // when the selected season changes, snap the date range back inside it: keep the existing
    // from/to only if they already sit within the new season (and stay ordered), else fall back to
    // the whole season. clampedSeasonId is persisted (not plain React state) so a page refresh -
    // which remounts this component and would otherwise start clampedSeasonId back at null - doesn't
    // look like a season change and reset the user's picked range; only an actual change of
    // 'nhlStats.season' (which the Table, Chart, and Playoffs pages all share) leaves it mismatched
    // with selectedSeason.seasonId. Adjusted during render, React's recommended derive-from-changing-value way.
    const [clampedSeasonId, setClampedSeasonId] = useLocalStorageState<number | null>('nhlStats.chart.clampedSeasonId', null)
    if (selectedSeason && selectedSeason.seasonId !== clampedSeasonId) {
        setClampedSeasonId(selectedSeason.seasonId)
        const fromKey = formatDateForApi(fromDate)
        const toKey = formatDateForApi(toDate)
        const rangeFitsSeason =
            fromKey >= selectedSeason.startDate && fromKey <= selectedSeason.endDate &&
            toKey >= selectedSeason.startDate && toKey <= selectedSeason.endDate &&
            fromKey < toKey
        // a new season unlocks the time window, so it opens on the whole season rather than a
        // window carried over from the last one
        setLockedDays(null)
        if (!rangeFitsSeason) {
            setFromDate(parseApiDateString(selectedSeason.startDate))
            setToDate(maxDate ?? parseApiDateString(selectedSeason.endDate))
        }
    }

    // hover logos are portaled into this shared layer - rendered as the very last child of
    // LineChart, so they always paint on top of every line regardless of which team's line
    // happens to be drawn last (each Line's own activeDot would otherwise be stacked per-line,
    // interleaved with the lines themselves, letting a later line's stroke cover an earlier
    // team's logo)
    const [logoOverlayNode, setLogoOverlayNode] = React.useState<SVGGElement | null>(null)

    // drives the docked (non-cursor-following) tooltip panel; Recharts' own Tooltip stays mounted
    // (with null visual content) purely so its activeDot/cursor machinery keeps working
    const [hoveredPayload, setHoveredPayload] = React.useState<ChartTooltipPayloadItem[] | null>(null)
    const [hoveredLabel, setHoveredLabel] = React.useState<string | undefined>(undefined)

    function handleChartMouseMove(state: { activePayload?: ChartTooltipPayloadItem[], activeLabel?: string }) {
        if (state.activePayload && state.activePayload.length > 0) {
            setHoveredPayload(state.activePayload)
            setHoveredLabel(state.activeLabel)
        }
    }

    function handleChartMouseLeave() {
        setHoveredPayload(null)
        setHoveredLabel(undefined)
    }

    function handleChartDoubleClick({activeLabel}: { activeLabel?: string }) {
        if (activeLabel) {
            // set the table date that the table uses to decide which data to show
            setTableDate(parseApiDateString(activeLabel))
            navigate({to: '/nhl_standings'})

            // also clear out the table's "clamped" season id, so that if we changed the
            // seasonId here on the chart to something other than the last season selected
            // on the table, the table doesn't "stomp us" by defaulting to "last day of
            // the selected season"
            if (selectedSeason) {
                setClampedTableSeasonId(selectedSeason.seasonId)
            }
        }
    }

    // the docked sidebar's row list only has content while the mouse is over the chart (it's
    // what populates hoveredPayload above), so a user can never move the mouse onto the sidebar
    // itself to scroll it - doing so leaves the chart and clears the very data they were trying to
    // scroll through. Forwarding wheel events from the chart area to the sidebar's own scroll
    // container solves that: scrolling while hovering the chart scrolls the list without the
    // mouse ever having to leave it. Native, non-passive listener for the same reason as the
    // line-type/logo-size wheel handlers above - React's synthetic onWheel can't preventDefault.
    //
    // chartWheelArea is state (a callback ref), not a plain useRef: this component itself doesn't
    // remount when chartArea's conditional branches swap (loading/error/empty vs. the real chart),
    // so a plain ref read inside a []-deps effect would only ever see the DOM node if it already
    // existed at TeamStandingsChart's own first render - it's usually still null then, mid-fetch,
    // and never gets attached once the chart later appears. State forces the effect to re-run
    // exactly when the node actually mounts.
    const [chartWheelArea, setChartWheelArea] = React.useState<HTMLDivElement | null>(null)
    const sidebarScrollRef = React.useRef<HTMLDivElement | null>(null)
    const chartCtrlWheelLastStepAtRef = React.useRef(0)
    React.useEffect(() => {
        if (chartWheelArea === null) {
            return
        }

        const handleWheel = (event: WheelEvent) => {
            if (Math.abs(event.deltaY) < 1) {
                return
            }

            // ctrl+wheel (or a trackpad pinch, which the browser reports the same way) resizes the
            // chart's own logos instead of scrolling the sidebar - preventDefault matters even more
            // here, since the browser's own default for ctrl+wheel is to zoom the whole page
            if (event.ctrlKey) {
                event.preventDefault()

                if (event.timeStamp - chartCtrlWheelLastStepAtRef.current < WHEEL_STEP_COOLDOWN_MS) {
                    return
                }
                chartCtrlWheelLastStepAtRef.current = event.timeStamp

                if (event.deltaY > 0) {
                    setLogoSize((current) => Math.max(MIN_LOGO_SIZE, current - LOGO_SIZE_STEP))
                } else {
                    setLogoSize((current) => Math.min(MAX_LOGO_SIZE, current + LOGO_SIZE_STEP))
                }
                return
            }

            const sidebarScroll = sidebarScrollRef.current
            if (sidebarScroll === null) {
                return
            }
            event.preventDefault()
            sidebarScroll.scrollTop += event.deltaY
        }

        chartWheelArea.addEventListener('wheel', handleWheel, {passive: false})
        return () => chartWheelArea.removeEventListener('wheel', handleWheel)
    }, [chartWheelArea, setLogoSize])

    const handleDecreaseLogoSize = () => setLogoSize((current) => Math.max(MIN_LOGO_SIZE, current - LOGO_SIZE_STEP))
    const handleIncreaseLogoSize = () => setLogoSize((current) => Math.min(MAX_LOGO_SIZE, current + LOGO_SIZE_STEP))

    // the "from" and "to" dates are never allowed to cross (from after to) or land on the same
    // day - whichever end the user just moved "wins", and the other end gets nudged out of the way,
    // unless the nudge would push it past the season's bounds (see src/lib/dateRange.ts)
    const applyDateRange = ({from, to}: DateRange) => {
        setFromDate(from)
        setToDate(to)
    }

    // while the time window is locked, moving either end moves both, keeping the window's width; one
    // that would run off either end of the season bounces back against it (see src/lib/dateRange.ts).
    // Both dates change in the same update, so the chart refetches once, for the moved window
    const handleFromDateSelect = (selected: Date | undefined) => {
        const newFrom = selected ?? new Date()
        applyDateRange(lockedDays === null
            ? rangeAfterFromMove(newFrom, toDate, minDate, maxDate)
            : lockedRangeFrom(newFrom, lockedDays, minDate, maxDate))
    }

    const handleToDateSelect = (selected: Date | undefined) => {
        const newTo = selected ?? new Date()
        applyDateRange(lockedDays === null
            ? rangeAfterToMove(newTo, fromDate, minDate, maxDate)
            : lockedRangeTo(newTo, lockedDays, minDate, maxDate))
    }

    // the window's width, the same count the lock keeps: To minus From
    const timeWindowDays = differenceInCalendarDays(toDate, fromDate)

    const handleToggleTimeWindowLock = () => {
        setLockedDays(lockedDays === null ? timeWindowDays : null)
    }

    // while locked, "from" can step no later than the season's last day less the window's width, and
    // "to" no earlier than its first day plus it, so a step button that couldn't move the window is
    // greyed out (and its wing stays folded) rather than doing nothing
    const fittedDays = lockedDays === null ? null : fittedLockedDays(lockedDays, minDate, maxDate)
    const fromNavMaxDate = fittedDays !== null && maxDate ? subDays(maxDate, fittedDays) : maxDate
    const toNavMinDate = fittedDays !== null && minDate ? addDays(minDate, fittedDays) : minDate

    const handleLineTypeChange = (value: string) => {
        if (isLineType(value)) {
            setLineType(value)
        }
    }

    const handleStatChange = (value: string) => {
        if (isStatType(value)) {
            setStatType(value)
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Toolbar controls. Each is built once here; the toolbar below places it either inline or in the
    // "More" menu, depending on how much room there is. Only one of those places renders at a time,
    // so each ref'd control is only ever mounted once.
    // ---------------------------------------------------------------------------------------------

    const seasonControl = <SeasonSelect value={resolvedSeason} onChange={setSeason} showLabel={false}/>

    const renderDateRange = ({wings, wingsCanOpen}: { wings: boolean, wingsCanOpen: boolean }) => (
        <div className='flex flex-row items-center gap-2 shrink-0'>
            <DatePickerWithNav id='date-picker-from' date={fromDate} setDate={handleFromDateSelect} tooltip='From' minDate={minDate} maxDate={maxDate} navMaxDate={fromNavMaxDate} wings={wings} wingsCanOpen={wingsCanOpen}/>
            <Tooltip>
                <TooltipTrigger asChild>
                    <Button
                        variant='ghost'
                        size='icon-xs'
                        className={cn('shrink-0', lockedDays === null ? 'text-muted-foreground' : 'text-foreground')}
                        onClick={handleToggleTimeWindowLock}
                        aria-pressed={lockedDays !== null}
                        aria-label={lockedDays === null ? 'Lock time window' : 'Unlock time window'}
                    >
                        {lockedDays === null ? <ArrowRightLeftIcon className='size-4'/> : <LockIcon className='size-4'/>}
                    </Button>
                </TooltipTrigger>
                <TooltipContent side='top' className='text-center'>
                    <div>Click to lock/unlock time window</div>
                    <div>(currently: {timeWindowDays} {timeWindowDays === 1 ? 'day' : 'days'})</div>
                </TooltipContent>
            </Tooltip>
            <DatePickerWithNav id='date-picker-to' date={toDate} setDate={handleToDateSelect} tooltip='To' minDate={minDate} maxDate={maxDate} navMinDate={toNavMinDate} wings={wings} wingsCanOpen={wingsCanOpen}/>
        </div>
    )

    const teamControl = <TeamChooser season={resolvedSeason} selected={selectedTeams} onChange={setSelectedTeams}/>
    const statControl = <StatSelector value={statName} onChange={handleStatChange}/>
    // in the menu its row carries the tooltip instead (see MenuRowTooltip)
    const statMenuControl = <StatSelector value={statName} onChange={handleStatChange} externalTooltip={statMenuTooltip}/>

    const modeControl = <ChartModeSwitch mode={chartMode} onChange={setChartMode}/>

    // NHL-99: only ever in the menus, whose row labels it and carries its tooltip (see MenuRowTooltip). No id: the
    // right-click menu (NHL-133) can show a second one beside the "More" menu's
    const leagueAverageSwitch = (
        <Switch aria-label='Show league average' checked={showLeagueAverage} onCheckedChange={setShowLeagueAverage}/>
    )

    // only ever in the "More" menu (NHL-124), whose row carries its tooltip (see MenuRowTooltip)
    const lineTypeMenuControl = (
        <div ref={lineTypeWheelRef} className='flex'>
            <Select
                value={lineType}
                onValueChange={handleLineTypeChange}
                onOpenChange={(open) => {
                    lineTypeOpenRef.current = open
                    lineTypeTooltip.onSelectOpenChange(open)
                }}
            >
                <div className='flex'>
                    <SelectTrigger
                        id='line-type-select'
                        style={lineTypeInputWidth !== undefined ? {width: `${lineTypeInputWidth + SELECT_CHEVRON_ALLOWANCE_PX}px`} : undefined}
                    >
                        <SelectValue placeholder='Select a line type'/>
                    </SelectTrigger>
                </div>
                <SelectContent position='popper' onCloseAutoFocus={lineTypeTooltip.onCloseAutoFocus}>
                    {lineTypes.map((item) => (
                        <SelectItem key={item} value={item}>
                            {item}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    )

    // only ever in the "More" menu (NHL-124), whose row label names it
    const dotsSwitch = (
        <Field orientation='horizontal' className='w-auto shrink-0 gap-2'>
            <Switch id='show-dots-switch' name='show-dots-switch' aria-label='Show dots' checked={showDots} onCheckedChange={setShowDots}/>
        </Field>
    )

    // only ever in the "More" menu (NHL-82), whose row label names it
    const gameDaysSwitch = (
        <Field orientation='horizontal' className='w-auto shrink-0 gap-2'>
            <Switch id='game-days-only-switch' name='game-days-only-switch' aria-label='Game days only' checked={gameDaysOnly} onCheckedChange={setGameDaysOnly}/>
        </Field>
    )

    const logoSizeStepper = (
        <div ref={logoSizeWheelRef} className='flex items-center gap-2 shrink-0'>
            <Button variant='outline' size='icon-xs' onClick={handleDecreaseLogoSize} disabled={logoSize <= MIN_LOGO_SIZE} aria-label='Smaller logos'>-</Button>
            <span className='px-1 tabular-nums'>{logoSize}px</span>
            <Button variant='outline' size='icon-xs' onClick={handleIncreaseLogoSize} disabled={logoSize >= MAX_LOGO_SIZE} aria-label='Bigger logos'>+</Button>
        </div>
    )

    // the swatch/logo choice spelled out, for menus where there's room for words
    const iconModeSegmented = (
        <div className='flex rounded-md border p-0.5'>
            {(['swatch', 'logo'] as const).map((mode) => (
                <button
                    key={mode}
                    type='button'
                    onClick={() => setSidebarIconMode(mode)}
                    aria-pressed={sidebarIconMode === mode}
                    className={cn('rounded-sm px-2.5 py-1 text-sm hover:bg-accent', sidebarIconMode === mode && 'bg-st-accent-tint font-medium')}
                >
                    {mode === 'swatch' ? 'Swatches' : 'Logos'}
                </button>
            ))}
        </div>
    )

    // only ever in the "More" menu (NHL-132): one button per duration, in ms
    const animationSegmented = (
        <div className='flex rounded-md border p-0.5'>
            {animationDurations.map((duration) => (
                <button
                    key={duration}
                    type='button'
                    onClick={() => setAnimationDuration(duration)}
                    aria-pressed={animationDuration === duration}
                    aria-label={`${duration} milliseconds`}
                    className={cn('rounded-sm px-2 py-1 text-sm tabular-nums hover:bg-accent', animationDuration === duration && 'bg-st-accent-tint font-medium')}
                >
                    {duration}
                </button>
            ))}
        </div>
    )

    const menuRowLabel: Record<MenuRow, string> = {
        stat: 'Stat',
        mode: 'Values',
        average: 'League average',
        lineType: 'Line type',
        dots: 'Show dots',
        gameDays: 'Game days only',
        logoSize: 'Logo size',
        iconMode: 'Sidebar shows',
        animation: 'Animation (ms)',
    }
    const menuRowControl = (row: MenuRow): React.ReactNode => {
        switch (row) {
            case 'stat': return statMenuControl
            case 'mode': return modeControl
            case 'average': return leagueAverageSwitch
            case 'lineType': return lineTypeMenuControl
            case 'dots': return dotsSwitch
            case 'gameDays': return gameDaysSwitch
            case 'logoSize': return logoSizeStepper
            case 'iconMode': return iconModeSegmented
            case 'animation': return animationSegmented
        }
    }
    // the rows that hold a <Select>, and its tooltip state
    const menuRowSelectTooltip: Partial<Record<MenuRow, SelectTooltip>> = {
        stat: statMenuTooltip,
        lineType: lineTypeTooltip,
    }
    // each menu's popover content, so a row's tooltip can check there's room for it left of the menu
    const [moreMenu, setMoreMenu] = React.useState<HTMLDivElement | null>(null)
    const [contextMenu, setContextMenu] = React.useState<HTMLDivElement | null>(null)
    // each row spans the menu's full width (a subgrid row with the menu's padding moved onto it), so
    // its tooltip starts at the menu's edge and its arrow lands on the middle of the row
    const renderMenuRows = (rows: MenuRow[], menu: HTMLElement | null) => (
        <div className='grid grid-cols-[auto_1fr] items-center gap-x-4 text-sm'>
            {rows.map((row) => (
                <React.Fragment key={row}>
                    {row === MENU_RULE_BEFORE && <Separator className='col-span-2 my-1.5'/>}
                    <MenuRowTooltip tip={MENU_ROW_TIPS[row]} menu={menu} selectTooltip={menuRowSelectTooltip[row]}>
                        <div className='col-span-2 grid grid-cols-subgrid items-center px-4 py-1.5'>
                            <span className='font-medium whitespace-nowrap'>{menuRowLabel[row]}</span>
                            <div className='flex justify-end'>{menuRowControl(row)}</div>
                        </div>
                    </MenuRowTooltip>
                </React.Fragment>
            ))}
        </div>
    )

    // NHL-133: right-clicking anywhere on the chart's card (the plot, its axes, the sidebar) opens a menu at the
    // pointer holding every row the "More" menu can hold, as it is in the narrowest layout, whatever the toolbar
    // shows inline. The two menus never stay open together (they share the controls' tooltip state), so each
    // closes the other.
    const [moreMenuOpen, setMoreMenuOpen] = React.useState(false)
    const [contextMenuOpen, setContextMenuOpen] = React.useState(false)
    // where the pointer was; kept after the menu closes, so it fades out where it was
    const [contextMenuPoint, setContextMenuPoint] = React.useState({x: 0, y: 0})
    // a zero-size anchor at that point, for the popover to place itself against. A new one per point, so the
    // popover re-places itself when a right-click lands somewhere else while it's open
    const contextMenuAnchor = React.useMemo(() => ({
        current: {getBoundingClientRect: () => DOMRect.fromRect({x: contextMenuPoint.x, y: contextMenuPoint.y, width: 0, height: 0})},
    }), [contextMenuPoint])

    const handleChartContextMenu = (event: React.MouseEvent<HTMLElement>) => {
        event.preventDefault()
        setMoreMenuOpen(false)
        setContextMenuPoint({x: event.clientX, y: event.clientY})
        setContextMenuOpen(true)
    }

    const handleMoreMenuOpenChange = (open: boolean) => {
        setMoreMenuOpen(open)
        if (open) {
            setContextMenuOpen(false)
        }
    }

    // ---- measure the toolbar and pick the first TOOLBAR_LAYOUTS entry that fits ---------------------
    const [toolbarRow, setToolbarRow] = React.useState<HTMLDivElement | null>(null)
    const [layoutLevel, setLayoutLevel] = React.useState(0)
    // whether both date pickers' outer wings have room to open inside the window
    const [wingsFit, setWingsFit] = React.useState(true)
    const fitObserverRef = React.useRef<ResizeObserver | null>(null)
    const itemWidthsRef = React.useRef<Record<string, number>>({...ESTIMATED_ITEM_WIDTHS})
    React.useLayoutEffect(() => {
        if (toolbarRow === null) {
            return
        }
        const fit = () => {
            // items never shrink, so what's on screen is each one's natural width
            toolbarRow.querySelectorAll<HTMLElement>('[data-toolbar-item]').forEach((el) => {
                itemWidthsRef.current[el.dataset.toolbarItem!] = el.getBoundingClientRect().width
            })
            const available = toolbarRow.clientWidth
            const gap = parseFloat(getComputedStyle(toolbarRow).columnGap) || 0
            const level = TOOLBAR_LAYOUTS.findIndex((layout) => toolbarLayoutWidth(layout, itemWidthsRef.current, gap) <= available)
            setLayoutLevel(level === -1 ? TOOLBAR_LAYOUTS.length - 1 : level)
            setWingsFit(dateWingsFitWindow(toolbarRow))
        }
        fit()
        // watches the row and every item in it, so a control that changes width (the team picker's
        // label once teams load, a webfont arriving) re-fits too, not just a window resize
        const observer = new ResizeObserver(fit)
        observer.observe(toolbarRow)
        fitObserverRef.current = observer
        return () => {
            observer.disconnect()
            fitObserverRef.current = null
        }
    }, [toolbarRow])
    // items come and go as the layout changes; observing a new one also measures it right away
    React.useLayoutEffect(() => {
        toolbarRow?.querySelectorAll<HTMLElement>('[data-toolbar-item]').forEach((el) => fitObserverRef.current?.observe(el))
    })
    const toolbarLayout = TOOLBAR_LAYOUTS[layoutLevel]

    const inlineItem = (row: InlineRow): React.ReactNode => {
        switch (row) {
            case 'stat': return statControl
            case 'mode': return modeControl
        }
    }

    // hidden twin of the longest line-type choice, measured to size the select; always mounted
    const lineTypeSizer = (
        <span
            ref={lineTypeSizerRef}
            aria-hidden
            className='pointer-events-none invisible absolute px-4 text-sm whitespace-nowrap'
        >
            {longestLineTypeName}
        </span>
    )

    const {data: teamStats, isPending, isPlaceholderData, error} = useTeamStats(fromDate, toDate)

    // the controls below stay mounted regardless of loading/error/selection state, so TeamChooser
    // never remounts (and loses its committed selection) on refetch; only the chart area swaps out
    let chartArea: React.ReactNode
    if (selectedTeams.length === 0) {
        chartArea = <p className='p-4 text-center'>No teams selected</p>
    } else if (isPending) {
        // nothing to draw yet. Once there is, a new date range keeps the old one up as placeholderData
        // (see useTeamStats), drawn below under a "Loading..." overlay
        chartArea = <p className='p-4 text-center'>Loading...</p>
    } else if (error) {
        chartArea = <p className='p-4 text-center'>An error occurred: {error.message}</p>
    } else {
        // clear out any old data
        const chartData: Record<string, string | number>[] = []
        const teamNameByAbbrev = new Map<string, string>()
        const teamLogoByAbbrev = new Map<string, string>()
        const teamColorByAbbrev = new Map<string, string>()

        // NHL-124: in Range mode each point is the team's stat over the range so far (see
        // statOverRange), measured from the team's standings on the range's first day, so every line
        // starts at zero
        const rangeStarts = chartMode === 'range' ? rangeStartByTeam(teamStats) : null
        // NHL-99: worked out over every team in the data, not just the visible ones
        const leagueAverages = showLeagueAverage ? leagueAverageByDate(statName, teamStats, rangeStarts) : null
        // NHL-82: with "Game days only" on, a team's line gets a point only on the days it played (and its first day),
        // and Recharts joins those points across the empty days (connectNulls). The sidebar still lists every team on
        // every day, from these: each day's value for every team, played or not (the league average isn't thinned out)
        const gameDays = gameDaysOnly ? gameDayEntries(teamStats) : null
        const sidebarValuesByDate = new Map<string, Record<string, number>>()

        teamStats.forEach((teamStatEntry: TeamStatEntry) => {
            // get data entry for the given date
            let existingDate = chartData.find((entry) => entry['date'] == teamStatEntry.date)
            if (!existingDate) {
                existingDate = {date: teamStatEntry.date}
                const leagueAverage = leagueAverages?.get(teamStatEntry.date)
                if (leagueAverage !== undefined) {
                    existingDate[LEAGUE_AVERAGE_KEY] = leagueAverage
                }
                chartData.push(existingDate)
            }

            // add an entry associating this team's abbreviation with this team's value of the stat
            const value = chartStatValue(statName, teamStatEntry, rangeStarts)
            if (gameDays === null || gameDays.has(teamStatEntry)) {
                existingDate[teamStatEntry.teamAbbrev] = value
            }
            if (gameDays !== null) {
                const sidebarValues = sidebarValuesByDate.get(teamStatEntry.date) ?? {}
                sidebarValues[teamStatEntry.teamAbbrev] = value
                sidebarValuesByDate.set(teamStatEntry.date, sidebarValues)
            }
            teamNameByAbbrev.set(teamStatEntry.teamAbbrev, teamStatEntry.teamName)
            teamLogoByAbbrev.set(teamStatEntry.teamAbbrev, themedLogoFilename(teamStatEntry.logo, teamStatEntry.logoDark, darkTheme))
            const lineColor = (darkTheme && teamStatEntry.chartLineColorDark) || teamStatEntry.chartLineColor
            if (lineColor) {
                teamColorByAbbrev.set(teamStatEntry.teamAbbrev, lineColor)
            }
        })

        const colorForTeam = (abbrev: string) => teamColorByAbbrev.get(abbrev) ?? randomColorForTeam(abbrev)

        // only show teams currently selected in the TeamChooser (guaranteed non-empty here)
        const teamAbbrevsInData = Array.from(teamNameByAbbrev.keys())
        const visibleTeamAbbrevs = teamAbbrevsInData.filter((abbrev) => selectedTeams.includes(abbrev))

        // smaller than logoSize so stacked logos' boxes overlap a bit - the logo artwork itself
        // has some blank padding baked into its own SVG, so touching boxes alone still look gapped
        const logoStackSpacing = logoSize - 8

        const chartConfig: ChartConfig = {}
        visibleTeamAbbrevs.forEach((abbrev) => {
            chartConfig[abbrev] = {
                label: teamNameByAbbrev.get(abbrev) ?? abbrev,
                color: colorForTeam(abbrev),
            }
        })
        if (leagueAverages) {
            chartConfig[LEAGUE_AVERAGE_KEY] = {label: 'League average', color: LEAGUE_AVERAGE_COLOR}
        }

        // teams tied on the selected stat at whichever date is currently hovered would render their active-dot
        // logos on top of each other; group them by that date's value and give each one after the
        // first an increasing offset so they lay out in a row instead of overlapping. Rows grow
        // leftward from the point, unless the longest row at that date would run past the plot's
        // left edge (a date near the start of the season); then every row at that date grows
        // rightward, so they all read the same way. Every team's point at one date shares one cx.
        function logoStackX(rowIndex: number, abbrev: string, cx: number): number {
            const centered = cx - logoSize / 2
            const row = chartData[rowIndex]
            const value = row?.[abbrev]
            if (typeof value !== 'number') return centered
            const tiedAbbrevs = visibleTeamAbbrevs.filter((candidate) => row[candidate] === value)
            const position = Math.max(tiedAbbrevs.indexOf(abbrev), 0)

            const tieCounts = new Map<number, number>()
            visibleTeamAbbrevs.forEach((candidate) => {
                const candidateValue = row[candidate]
                if (typeof candidateValue === 'number') tieCounts.set(candidateValue, (tieCounts.get(candidateValue) ?? 0) + 1)
            })
            const longestRow = Math.max(...tieCounts.values())
            const direction = centered - (longestRow - 1) * logoStackSpacing < PLOT_LEFT ? 1 : -1
            return centered + direction * position * logoStackSpacing
        }

        // while the mouse isn't over the chart, it rests on the latest day: each line's logo sits on its
        // right end and the sidebar lists that day's values. A team's right end is its last day with a
        // value (normally the chart's last day, the same for every team)
        const atRest = hoveredPayload === null
        const lastIndexByAbbrev = new Map<string, number>()
        chartData.forEach((row, rowIndex) => {
            visibleTeamAbbrevs.forEach((abbrev) => {
                if (typeof row[abbrev] === 'number') lastIndexByAbbrev.set(abbrev, rowIndex)
            })
        })
        const latestPayload: ChartTooltipPayloadItem[] = visibleTeamAbbrevs
            .filter((abbrev) => lastIndexByAbbrev.has(abbrev))
            .map((abbrev) => ({
                dataKey: abbrev,
                name: abbrev,
                value: chartData[lastIndexByAbbrev.get(abbrev)!][abbrev],
                color: colorForTeam(abbrev),
            }))
        // NHL-99: the league average's row at rest is the latest day's, the day the label names
        const latestLeagueAverage = chartData.length > 0 ? chartData[chartData.length - 1][LEAGUE_AVERAGE_KEY] : undefined
        if (typeof latestLeagueAverage === 'number') {
            latestPayload.push({dataKey: LEAGUE_AVERAGE_KEY, name: LEAGUE_AVERAGE_NAME, value: latestLeagueAverage, color: LEAGUE_AVERAGE_COLOR})
        }
        const latestLabel = chartData.length > 0 ? String(chartData[chartData.length - 1]['date']) : undefined

        // NHL-82: with "Game days only" on, Recharts' hover payload leaves out the teams with no point on the hovered
        // day, so the sidebar's rows come from that day's values for every team instead
        function sidebarPayloadForDate(date: string | undefined): ChartTooltipPayloadItem[] | null {
            const sidebarValues = date === undefined ? undefined : sidebarValuesByDate.get(date)
            if (sidebarValues === undefined) {
                return null
            }
            const payload: ChartTooltipPayloadItem[] = visibleTeamAbbrevs
                .filter((abbrev) => abbrev in sidebarValues)
                .map((abbrev) => ({dataKey: abbrev, name: abbrev, value: sidebarValues[abbrev], color: colorForTeam(abbrev)}))
            const leagueAverage = chartData.find((row) => row['date'] === date)?.[LEAGUE_AVERAGE_KEY]
            if (typeof leagueAverage === 'number') {
                payload.push({dataKey: LEAGUE_AVERAGE_KEY, name: LEAGUE_AVERAGE_NAME, value: leagueAverage, color: LEAGUE_AVERAGE_COLOR})
            }
            return payload
        }
        const sidebarPayload = hoveredPayload === null
            ? (gameDays !== null ? sidebarPayloadForDate(latestLabel) ?? latestPayload : latestPayload)
            : (gameDays !== null ? sidebarPayloadForDate(hoveredLabel) ?? hoveredPayload : hoveredPayload)

        // the logo drawn at a point: portaled into the shared top-most overlay layer (see
        // logoOverlayNode) rather than rendered inline, so it always paints on top of every line
        function renderLogo(abbrev: string, key: string | undefined, index: number, cx: number, cy: number): React.ReactElement | null {
            const logoFilename = teamLogoByAbbrev.get(abbrev)
            if (!logoFilename) return null
            const logo = (
                <image
                    key={key}
                    href={getTeamLogoUrl(logoFilename, '2x')}
                    x={logoStackX(index, abbrev, cx)}
                    y={cy - logoSize / 2}
                    width={logoSize}
                    height={logoSize}
                />
            )
            return logoOverlayNode ? createPortal(logo, logoOverlayNode, key) : <g key={key}>{logo}</g>
        }

        // each line's ordinary points: the plain small circle when "Show Dots" is on (what Recharts
        // draws for dot={true}), and at rest the team's logo on the line's right end. Recharts doesn't
        // draw these until a line's draw-in animation finishes, so the resting logos arrive with it
        function renderLineDot(abbrev: string) {
            // null draws nothing at that point; Recharts' type wants an element, but it just
            // renders whatever comes back as a child
            return ((props: unknown) => {
                const {key, cx, cy, index, ...dotProps} = props as { key?: string, cx?: number, cy?: number, index?: number }
                if (atRest && index !== undefined && index === lastIndexByAbbrev.get(abbrev)) {
                    return renderLogo(abbrev, key, index, cx ?? 0, cy ?? 0)
                }
                return showDots ? <Dot key={key} cx={cx} cy={cy} {...dotProps} className='recharts-line-dot'/> : null
            }) as (props: unknown) => React.ReactElement<SVGElement>
        }

        // shown only for the point the user is currently hovering over (Recharts' "active dot");
        // every other point still uses the plain small circle, gated by the "Show Dots" checkbox.
        // the logo itself is portaled into the shared top-most overlay layer (see logoOverlayNode)
        // rather than rendered inline here, so it always paints on top of every line
        function renderActiveDot(abbrev: string) {
            // the (props:unknown) and 'props as...' bits are a little loosey-goosey, but the fact is
            // Recharts' activeDot type only accepts (props: unknown) => JSX.Element here - its own
            // DotProps type doesn't even declare the index/value fields it actually passes at runtime
            return (props: unknown) => {
                const {key, cx, cy, index, value} = props as { key?: string, cx?: number, cy?: number, index?: number, value?: number }
                const logo = typeof value === 'number' && typeof index === 'number' ? renderLogo(abbrev, key, index, cx ?? 0, cy ?? 0) : null
                if (logo) {
                    return logo
                }

                return <Dot key={key} cx={cx} cy={cy} r={4} fill={colorForTeam(abbrev)} stroke={colorForTeam(abbrev)}/>
            }
        }

        chartArea = (
            <div className='relative flex h-full w-full flex-row'>
                {/* NHL-132: while a new date range loads, the old range's chart stays up (the
                    placeholderData from useTeamStats) and this sits on top of it where the plain
                    "Loading..." used to be. Keeping the same LineChart mounted is what lets Recharts
                    animate the lines to the new data once it lands, as it does between cached ranges.
                    It fades in after a short delay, so a quick fetch shows no overlay at all */}
                {isPlaceholderData && (
                    <div
                        role='status'
                        className='pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-md border bg-card/75 px-4 py-2 shadow-sm backdrop-blur-[2px] animate-in fade-in duration-200 delay-200 fill-mode-backwards'
                    >
                        Loading...
                    </div>
                )}
                {/* wraps ChartContainer (rather than ref-ing it directly) purely so the wheel
                    listener above has a plain DOM node to attach to */}
                <div ref={setChartWheelArea} className='h-full min-w-0 flex-1'>
                    <ChartContainer config={chartConfig} className='h-full w-full aspect-auto'>
                        <LineChart
                            data={chartData}
                            onMouseMove={handleChartMouseMove}
                            onMouseLeave={handleChartMouseLeave}
                            onDoubleClick={handleChartDoubleClick}
                            margin={{
                                // a hovered logo is centered on its point, so one at the y-axis max reaches
                                // half a logo above the plot area; leave room for it rather than clipping it
                                top: Math.max(12, logoSize / 2 + 2),
                                bottom: 12,
                                left: CHART_MARGIN_LEFT,
                                right: 12 + logoSize / 2,
                            }}
                        >
                            <CartesianGrid vertical={false} stroke='var(--navbar-bg)'/>
                            <XAxis
                                dataKey='date'
                                tickLine={true}
                                axisLine={true}
                                tickMargin={8}
                                interval={Math.max(Math.ceil(chartData.length / 11) - 1, 0)}
                                tickFormatter={(value: string) => value.slice(5)}
                            />
                            <YAxis
                                width={Y_AXIS_WIDTH}
                                tickLine={true}
                                axisLine={true}
                                tickMargin={8}
                                domain={([dataMin, dataMax]: [number, number]) => {
                                    // goalDiff can go negative, so we'll not fuss with that...
                                    if (statName === 'goalDiff') {
                                        return [dataMin, dataMax]
                                    } else {
                                        // no other stat can go negative (in Range mode either: see statOverRange),
                                        // so the axis shouldn't dip below zero just to pad the bottom of the chart;
                                        // the top tracks the data exactly, with no headroom padding above the current max
                                        const dataMinPadding = Math.max((dataMax - dataMin) * 0.1, 1)
                                        return [Math.max(0, Math.floor(dataMin - dataMinPadding)), dataMax]
                                    }
                                }}
                                label={{value: statToLabel(statName), angle: -90, position: 'insideLeft'}}
                            />
                            <ChartTooltip cursor={true} content={() => null}/>
                            {/* NHL-99: drawn first, so every team's line runs over it. No dots, and nothing
                                drawn where the pointer is: the sidebar carries its value */}
                            {leagueAverages && (
                                <Line
                                    key={LEAGUE_AVERAGE_KEY}
                                    dataKey={LEAGUE_AVERAGE_KEY}
                                    name={LEAGUE_AVERAGE_NAME}
                                    type={lineType}
                                    stroke={LEAGUE_AVERAGE_COLOR}
                                    strokeWidth={LEAGUE_AVERAGE_STROKE_WIDTH}
                                    strokeLinecap='round'
                                    animationDuration={animationDuration}
                                    dot={false}
                                    activeDot={false}
                                />
                            )}
                            {visibleTeamAbbrevs.map((abbrev) => (
                                <Line
                                    key={abbrev}
                                    dataKey={abbrev}
                                    type={lineType}
                                    stroke={colorForTeam(abbrev)}
                                    strokeWidth={2}
                                    animationDuration={animationDuration}
                                    dot={atRest || showDots ? renderLineDot(abbrev) : false}
                                    activeDot={renderActiveDot(abbrev)}
                                    connectNulls={gameDaysOnly}
                                />
                            ))}
                            {/* pointerEvents='none': these <image>s are purely decorative - hover
                                tracking is driven by mouse position over the chart container, not by
                                which element the cursor is over - so nothing depends on them receiving
                                pointer events. Without this, clicking a logo lets the browser treat it
                                as a native selectable/draggable image, which shows its own selection
                                outline around the whole overlay group until something else clears it */}
                            <g ref={setLogoOverlayNode} pointerEvents='none'/>
                        </LineChart>
                    </ChartContainer>
                </div>
                <DockedTooltipPanel
                    payload={sidebarPayload}
                    label={hoveredPayload === null ? latestLabel : hoveredLabel}
                    scrollContainerRef={sidebarScrollRef}
                    teamLogoByAbbrev={teamLogoByAbbrev}
                    sidebarIconMode={sidebarIconMode}
                    statType={statName}
                    title={statToLabel(statName)}
                />
            </div>
        )
    }

    const lastLayout = layoutLevel === TOOLBAR_LAYOUTS.length - 1
    const toolbar = (
        <div
            ref={setToolbarRow}
            // only the narrowest layout, which may still not fit a phone-width window, may wrap. The row
            // doesn't clip, so open date wings are bounded by the window rather than the toolbar
            className={cn('w-full flex flex-row items-center gap-3 py-2 shrink-0', lastLayout ? 'flex-wrap' : 'flex-nowrap')}
        >
            <div data-toolbar-item='season' className='shrink-0'>{seasonControl}</div>
            <div data-toolbar-item={`dates:${toolbarLayout.dates}`} className='shrink-0'>
                {renderDateRange({
                    wings: toolbarLayout.dates === 'wings',
                    wingsCanOpen: wingsFit,
                })}
            </div>
            <div data-toolbar-item='teams' className='shrink-0'>{teamControl}</div>
            {toolbarLayout.inline.map((row) => (
                <div key={row} data-toolbar-item={row} className='shrink-0'>{inlineItem(row)}</div>
            ))}
            <div data-toolbar-item='more' className='ml-auto shrink-0'>
                <Popover open={moreMenuOpen} onOpenChange={handleMoreMenuOpenChange}>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <PopoverTrigger asChild>
                                <Button variant='outline' size='icon' className='border-neutral-800' aria-label='More options'>
                                    <EllipsisIcon/>
                                </Button>
                            </PopoverTrigger>
                        </TooltipTrigger>
                        <TooltipContent side='top'>More options</TooltipContent>
                    </Tooltip>
                    {/* the menu's vertical padding stays here; its side padding moves onto each row (see renderMenuRows) */}
                    <PopoverContent ref={setMoreMenu} align='end' className='w-auto px-0 py-2.5'>
                        {renderMenuRows(menuRows(toolbarLayout), moreMenu)}
                    </PopoverContent>
                </Popover>
            </div>
        </div>
    )

    // outside the card in the component tree, so right-clicks inside it (or its selects' lists) don't bubble to the
    // card's handler; opens down and right of the pointer, flipping and shifting to stay in the window
    const chartContextMenu = (
        <Popover open={contextMenuOpen} onOpenChange={setContextMenuOpen}>
            <PopoverAnchor virtualRef={contextMenuAnchor}/>
            <PopoverContent
                ref={setContextMenu}
                side='bottom'
                align='start'
                sideOffset={2}
                collisionPadding={8}
                aria-label='Chart options'
                className='w-auto px-0 py-2.5'
                // no right-click menu of the browser's over this one
                onContextMenu={(event) => event.preventDefault()}
                // focus the menu itself rather than its first control: opened by a right-click, a focused stat select
                // would wear its keyboard focus ring (the "More" menu, opened by a click, doesn't). Tab still moves
                // into the rows, and Escape closes it
                onOpenAutoFocus={(event) => {
                    event.preventDefault()
                    ;(event.currentTarget as HTMLElement | null)?.focus()
                }}
            >
                {renderMenuRows(MENU_ROW_ORDER, contextMenu)}
            </PopoverContent>
        </Popover>
    )

    return (
        <div className='h-full flex flex-col px-4'>
            {lineTypeSizer}
            {toolbar}
            {chartContextMenu}
            <div className='flex-1 min-h-0 flex justify-center'>
                <Card className='w-full flex flex-col overflow-hidden' onContextMenu={handleChartContextMenu}>
                    <CardContent className='flex-1 min-h-0 overflow-hidden'>
                        {chartArea}
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}
