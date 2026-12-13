'use client'

import {useEffect, useRef} from 'react'
import {Dice5Icon} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {FieldLabel} from '@/components/ui/field.tsx'
import {Switch} from '@/components/ui/switch'
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '@/components/ui/select'
import {Tooltip, TooltipContent, TooltipTrigger} from '@/components/ui/tooltip'
import {isTeamCountFraction, teamCountForFraction, teamCountFractions, type TeamCountFraction} from '@/lib/quiz.ts'
import {useLocalStorageState} from '@/lib/useLocalStorageState.ts'

function randomOf<T>(items: readonly T[]): T {
    return items[Math.floor(Math.random() * items.length)]
}

// a single wheel flick (especially on a trackpad) fires a burst of events; only step one entry
// per this window so one gesture doesn't skip across several choices (mirrors EraSelect)
const WHEEL_STEP_COOLDOWN_MS = 120

type QuizToolbarProps = {
    showTeamNames: boolean
    onShowTeamNamesChange: (showTeamNames: boolean) => void
    // hands the freshly-rolled team-count fraction up to the parent, which owns the era +
    // launches the round once that era's teams have loaded
    onRandomizeAndGo: (fraction: TeamCountFraction) => void
    onGo: (teamCount: number) => void
    totalTeams: number
}

export default function QuizToolbar({showTeamNames, onShowTeamNamesChange, onRandomizeAndGo, onGo, totalTeams}: QuizToolbarProps) {
    const [teamCountFraction, setTeamCountFraction] = useLocalStorageState<TeamCountFraction>('nhlStats.quiz.teamCountFraction', 'quarter', {
        deserialize: (raw) => {
            const parsed = JSON.parse(raw)
            return typeof parsed === 'string' && isTeamCountFraction(parsed) ? parsed : 'quarter'
        },
    })

    const teamCount = teamCountForFraction(teamCountFraction, totalTeams)

    // selection is keyed by fraction, not by the displayed team count - the count for each
    // fraction shifts whenever totalTeams changes (i.e. the season changes), so tying selection
    // to the numeric label would silently lose the user's choice the moment the numbers moved
    const handleTeamCountFractionChange = (value: string) => {
        if (isTeamCountFraction(value)) {
            setTeamCountFraction(value)
        }
    }

    // roll the team-count fraction here (this component owns it), then let the parent roll the
    // era and kick off the round ("Show Team Names" isn't randomized)
    const handleRandomizeAndGo = () => {
        const fraction = randomOf(teamCountFractions)
        setTeamCountFraction(fraction)
        onRandomizeAndGo(fraction)
    }

    // mousewheel steps through the four fractions while the dropdown is closed and the pointer is
    // over the control - wheel down = fewer teams, wheel up = more. Native, non-passive listener
    // (React's synthetic onWheel is passive, so it can't preventDefault the page scroll); attached
    // once since setTeamCountFraction is stable and the step uses the functional updater form.
    const wheelWrapperRef = useRef<HTMLDivElement | null>(null)
    const selectOpenRef = useRef(false)
    const lastWheelStepAtRef = useRef(0)

    useEffect(() => {
        const wrapper = wheelWrapperRef.current
        if (wrapper === null) {
            return
        }

        const handleWheel = (event: WheelEvent) => {
            if (selectOpenRef.current || Math.abs(event.deltaY) < 1) {
                return
            }
            event.preventDefault()

            if (event.timeStamp - lastWheelStepAtRef.current < WHEEL_STEP_COOLDOWN_MS) {
                return
            }
            lastWheelStepAtRef.current = event.timeStamp

            const step = event.deltaY > 0 ? 1 : -1
            setTeamCountFraction((current) => {
                const currentIndex = teamCountFractions.indexOf(current)
                const nextIndex = Math.min(Math.max(currentIndex + step, 0), teamCountFractions.length - 1)
                return teamCountFractions[nextIndex]
            })
        }

        wrapper.addEventListener('wheel', handleWheel, {passive: false})
        return () => wrapper.removeEventListener('wheel', handleWheel)
    }, [setTeamCountFraction])

    return (
        <div className="flex flex-row items-center gap-4">
            <div className="flex flex-row items-center gap-2 shrink-0">
                {/* the labels shorten as the toolbar narrows (it's a container: see LeagueShapeQuiz):
                    "Show Team Names" first, as it saves the most, then this one */}
                <FieldLabel htmlFor="quiz-team-count" className="whitespace-nowrap">
                    <span className="hidden @min-[26rem]:inline">Number of teams:</span>
                    <span className="@min-[26rem]:hidden">Teams:</span>
                </FieldLabel>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <div ref={wheelWrapperRef} className="flex">
                            <Select
                                value={teamCountFraction}
                                onValueChange={handleTeamCountFractionChange}
                                onOpenChange={(open) => {selectOpenRef.current = open}}
                            >
                                <SelectTrigger id="quiz-team-count" className="w-20">
                                    {/* the shown number is derived from totalTeams, so render it directly
                                        rather than relying on the selected item's text */}
                                    <SelectValue>{teamCount}</SelectValue>
                                </SelectTrigger>
                                <SelectContent position='popper'>
                                    {teamCountFractions.map((fraction) => (
                                        <SelectItem key={fraction} value={fraction}>
                                            {teamCountForFraction(fraction, totalTeams)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-center">Sort 100%, 75%, 50%, or 25%<br/>of the teams</TooltipContent>
                </Tooltip>
            </div>
            <div className="flex flex-row items-center gap-2 shrink-0">
                <Switch id="quiz-show-team-names" checked={showTeamNames} onCheckedChange={onShowTeamNamesChange} aria-label="Show Team Names"/>
                <FieldLabel htmlFor="quiz-show-team-names" className="whitespace-nowrap">
                    <span className="hidden @min-[31rem]:inline">Show Team Names</span>
                    <span className="@min-[31rem]:hidden">Names</span>
                </FieldLabel>
            </div>
            <div className="ml-auto flex flex-row items-center">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            variant="outline"
                            size="icon-sm"
                            className="rounded-r-none border-neutral-500/50"
                            onClick={handleRandomizeAndGo}
                            aria-label="Randomize and Go!"
                        >
                            <Dice5Icon/>
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">Randomize and Go!</TooltipContent>
                </Tooltip>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            className="rounded-l-none bg-st-accent text-st-accent-ink hover:bg-st-accent-soft-ink"
                            onClick={() => onGo(teamCount)}
                        >
                            Go!
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">Start the quiz!</TooltipContent>
                </Tooltip>
            </div>
        </div>
    )
}
