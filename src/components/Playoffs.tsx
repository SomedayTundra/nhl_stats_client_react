import * as React from 'react'
import {SeasonSelect} from '@/components/SeasonSelect.tsx'
import PlayoffBracket from '@/components/PlayoffBracket.tsx'
import WildcardStandings from '@/components/WildcardStandings.tsx'
import {Tooltip, TooltipContent, TooltipTrigger} from '@/components/ui/tooltip.tsx'
import {usePlayoffs} from '@/hooks/usePlayoffs.ts'
import {useSeasonInfo} from '@/hooks/useSeasonInfo.ts'
import {useWildcard} from '@/hooks/useWildcard.ts'
import {buildBracketView} from '@/lib/playoffBracket.ts'
import {seasonIdToLabel} from '@/lib/season.ts'
import {useLocalStorageState} from '@/lib/useLocalStorageState.ts'
import {cn} from '@/lib/utils.ts'

// also set from outside the page: the nav bar's Cup logo picks the mode it opens in (CupChampionLogo)
export type PlayoffsMode = 'bracket' | 'wildcard'
type Availability = Record<PlayoffsMode, boolean | undefined>

const MODES: {mode: PlayoffsMode; label: string; tooltip: string}[] = [
    {mode: 'bracket', label: 'Bracket', tooltip: 'Show the playoff bracket for this season'},
    {mode: 'wildcard', label: 'Wildcard', tooltip: 'Show the end-of-year wildcard standings for this season'},
]

// a single wheel flick (especially on a trackpad) fires a burst of events; events closer together
// than this count as one gesture, the same window EraSelect and the Jira page's status filter use. Unlike those
// (which step through a list, so a long gesture may step more than once), this measures from the
// gesture's previous *event*, not its previous flip: a two-way toggle flipping every 120ms through
// one long swipe would just bounce back and forth
const WHEEL_GESTURE_GAP_MS = 120

// the last value that wasn't undefined. A season change starts its queries over, so for a moment
// nothing is known about the new season; holding the old answer until the new one lands means a
// button only changes state when the answer actually differs, rather than enabling while we wait
// and then disabling again
function useLastDefined<T>(value: T | undefined): T | undefined {
    const [last, setLast] = React.useState(value)
    if (value !== undefined && value !== last) {
        setLast(value)
    }
    return value ?? last
}

// two buttons that act as one control: the chosen mode is pressed, and a mode the season doesn't
// have (no bracket yet, or a season before the wildcard format) is unavailable. Unavailable buttons
// are aria-disabled rather than disabled, because a disabled button gets no pointer events, and
// these still need to show their tooltip and take the mousewheel
function ModeSwitch({mode, available, seasonLabel, onChange}: {
    mode: PlayoffsMode
    available: Availability
    seasonLabel: string
    onChange: (mode: PlayoffsMode) => void
}) {
    const groupRef = React.useRef<HTMLDivElement | null>(null)

    // only a mode the season is known to have can be picked; one that's still loading on first
    // visit counts as unavailable, the pressed one excepted
    const isUnavailable = (option: PlayoffsMode) => option !== mode && available[option] !== true

    // latest-value refs so the wheel listener is attached once
    const modeRef = React.useRef(mode)
    const isUnavailableRef = React.useRef(isUnavailable)
    const onChangeRef = React.useRef(onChange)
    const lastWheelAtRef = React.useRef(-Infinity)
    React.useEffect(() => {
        modeRef.current = mode
        isUnavailableRef.current = isUnavailable
        onChangeRef.current = onChange
    })

    // native, non-passive wheel listener: React's synthetic onWheel is passive, so it can't
    // preventDefault the page scroll. Either direction flips to the other mode, if it's available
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
            // only the first event of a gesture flips; every event extends the gesture
            const continuesGesture = event.timeStamp - lastWheelAtRef.current < WHEEL_GESTURE_GAP_MS
            lastWheelAtRef.current = event.timeStamp
            if (continuesGesture) {
                return
            }
            const next: PlayoffsMode = modeRef.current === 'bracket' ? 'wildcard' : 'bracket'
            if (!isUnavailableRef.current(next)) {
                onChangeRef.current(next)
            }
        }
        group.addEventListener('wheel', handleWheel, {passive: false})
        return () => group.removeEventListener('wheel', handleWheel)
    }, [])

    return (
        <div ref={groupRef} role='group' aria-label='Playoffs view' className='inline-flex rounded-md border border-neutral-800 dark:border-input overflow-hidden shrink-0'>
            {MODES.map(({mode: option, label, tooltip}) => {
                const unavailable = isUnavailable(option)
                return (
                    <Tooltip key={option}>
                        <TooltipTrigger asChild>
                            <button
                                type='button'
                                aria-pressed={mode === option}
                                aria-disabled={unavailable}
                                onClick={() => {
                                    if (!unavailable) onChange(option)
                                }}
                                className={cn(
                                    'h-9 px-4 text-sm font-medium select-none not-first:border-l border-neutral-800 dark:border-input',
                                    mode === option
                                        ? 'bg-st-accent text-st-accent-ink'
                                        : 'hover:bg-accent hover:text-accent-foreground',
                                    'aria-disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:hover:bg-transparent aria-disabled:hover:text-inherit',
                                )}
                            >
                                {label}
                            </button>
                        </TooltipTrigger>
                        <TooltipContent side='top'>
                            {tooltip}
                            {unavailable && available[option] === false && (
                                <span className='block opacity-75'>
                                    {option === 'bracket'
                                        ? `(${seasonLabel} has no playoff bracket yet)`
                                        : `(${seasonLabel} didn't use the wildcard format)`}
                                </span>
                            )}
                        </TooltipContent>
                    </Tooltip>
                )
            })}
        </div>
    )
}

export default function Playoffs() {
    // NHL-49: have table, chart, and playoffs all sync to the same season 'nhlStats.season'
    const [season, setSeasonId] = useLocalStorageState<string>('nhlStats.season', '')
    const [chosenMode, setChosenMode] = useLocalStorageState<PlayoffsMode>('nhlStats.playoffs.mode', 'bracket')

    // defaultSeasonInfo = get the "current" seasonInfo by calling useSeasonInfo with no seasonId specified
    const {data: defaultSeasonInfo} = useSeasonInfo()
    const defaultSeasonId = defaultSeasonInfo ? String(defaultSeasonInfo.seasonId) : ''

    // if we had something stored locally under 'nhlStats.season', use that seasonId, otherwise, use the defaultSeasonId
    const resolvedSeasonId = season || defaultSeasonId

    // which views this season has: undefined until its query answers. These share their query
    // keys with PlayoffBracket and WildcardStandings, so nothing is fetched twice
    const playoffs = usePlayoffs(resolvedSeasonId)
    const wildcard = useWildcard(resolvedSeasonId)
    const available: Availability = {
        bracket: playoffs.isSuccess ? buildBracketView(playoffs.data) !== null : undefined,
        wildcard: wildcard.isSuccess ? wildcard.data.conferences.length > 0 : undefined,
    }

    // the bracket is the default, but a season with no bracket yet (one still being played) shows
    // its wildcard standings instead, and a season from before the wildcard format shows its
    // bracket whatever was picked last. The pick itself is kept for the next season that has both.
    // This goes by what's actually known about the selected season; only the switch's look holds
    // the previous season's answers while the new ones load
    const otherMode: PlayoffsMode = chosenMode === 'bracket' ? 'wildcard' : 'bracket'
    const mode: PlayoffsMode = available[chosenMode] === false && available[otherMode] !== false ? otherMode : chosenMode
    const shownAvailable: Availability = {
        bracket: useLastDefined(available.bracket),
        wildcard: useLastDefined(available.wildcard),
    }

    //
    // a SeasonSelect and the Bracket/Wildcard switch at the top left
    //
    // the playoff bracket or the wildcard standings for the selected season take up the rest of the space
    //
    return (
        <div className='h-full flex flex-col px-4'>
            <div className='w-full flex flex-row items-center gap-4 py-2 top-controls-container shrink-0'>
                <SeasonSelect value={resolvedSeasonId} onChange={setSeasonId}/>
                <ModeSwitch
                    mode={mode}
                    available={shownAvailable}
                    seasonLabel={resolvedSeasonId ? seasonIdToLabel(resolvedSeasonId) : 'This season'}
                    onChange={setChosenMode}
                />
            </div>
            <div className='flex-1 min-h-0 flex justify-center'>
                {mode === 'bracket' ? (
                    <PlayoffBracket seasonId={resolvedSeasonId}/>
                ) : (
                    <div className='w-full border rounded-lg overflow-auto'>
                        <WildcardStandings seasonId={resolvedSeasonId}/>
                    </div>
                )}
            </div>
        </div>
    )
}
