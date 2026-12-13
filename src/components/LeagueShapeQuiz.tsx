'use client'

import * as React from 'react'
import {DndContext, DragOverlay, type DragEndEvent, type DragStartEvent} from '@dnd-kit/core'
import {UnplacedTeamBucket, UNPLACED_TEAM_BUCKET_DROPPABLE_ID, type QuizResultsSummary} from '@/components/UnplacedTeamBucket.tsx'
import {LeagueBoard} from '@/components/LeagueBoard.tsx'
import {TeamInfoCardView} from '@/components/TeamInfoCard.tsx'
import QuizToolbar from '@/components/QuizToolbar.tsx'
import {EraSelect} from '@/components/EraSelect.tsx'
import {defaultSeasonId, getSeasonEntry, isValidSeasonId, validSeasonIds, type SeasonId} from '@/lib/seasonId.ts'
import {divisionDroppableId, teamCountForFraction, type QuizGuess, type TeamCountFraction} from '@/lib/quiz.ts'
import {useLocalStorageState} from '@/lib/useLocalStorageState.ts'
import {useTeamInfo} from '@/hooks/useTeamInfo.ts'
import type {TeamInfo} from '@/lib/teamGrouping.ts'

function pickRandomTeams(allTeams: TeamInfo[], count: number): TeamInfo[] {
    const shuffled = [...allTeams]
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    return shuffled.slice(0, count)
}

function randomOf<T>(items: readonly T[]): T {
    return items[Math.floor(Math.random() * items.length)]
}

export default function LeagueShapeQuiz() {
    const [season, setSeason] = useLocalStorageState<SeasonId>('nhlStats.quiz.season', defaultSeasonId, {
        deserialize: (raw) => {
            const parsed = JSON.parse(raw)
            return typeof parsed === 'string' && isValidSeasonId(parsed) ? parsed : defaultSeasonId
        },
    })

    const {data: teams, isPending, error} = useTeamInfo(season)

    // teams the player has dragged out of the league board and into the bucket; everything else
    // renders in its correct conference/division on the board
    const [unplacedAbbrevs, setUnplacedAbbrevs] = React.useState<Set<string>>(new Set())
    const [activeTeamAbbrev, setActiveTeamAbbrev] = React.useState<string | null>(null)
    const [showTeamNames, setShowTeamNames] = useLocalStorageState<boolean>('nhlStats.quiz.showTeamNames', true)

    // every drop onto a division this round, right or wrong, in order; the scoreboard's counts come
    // from it, and the post-quiz summary lists it
    const [guesses, setGuesses] = React.useState<QuizGuess[]>([])
    const correctGuesses = guesses.filter((guess) => guess.correct).length
    const incorrectGuesses = guesses.length - correctGuesses

    const [isRunning, setIsRunning] = React.useState(false)

    // the season that was selected when a "Go" button last started a round; the board's header
    // shows it, e.g. "NATIONAL HOCKEY LEAGUE (1998-1999)". Cleared when the era changes, since
    // the board then shows the new era's teams.
    const [goSeason, setGoSeason] = React.useState<SeasonId | null>(null)

    // a frozen snapshot of the round that just finished; while set, it's what the
    // UnplacedTeamBucket shows instead of its header + drop zone. Snapshotting (rather than
    // reading live state) is what lets it stay put while the user fiddles with the era /
    // team-count / show-names controls afterwards - only the next "Go!" clears it.
    const [completedRound, setCompletedRound] = React.useState<QuizResultsSummary | null>(null)

    // how many teams the current/most recently finished round started with - used for the win
    // screen's "you correctly sorted X teams" summary, since that's a round-scoped fact rather
    // than something derivable from the (ongoing) correct/incorrect guess counters
    const [roundTeamCount, setRoundTeamCount] = React.useState(0)

    // set by "Randomize & Go": the toolbar-rolled team-count fraction, held until the newly-rolled
    // era's team list finishes loading (see the effect below), then consumed to start the round
    const [pendingRandomFraction, setPendingRandomFraction] = React.useState<TeamCountFraction | null>(null)

    // "Randomize & Go" rolls the era right here, but a round can't be built until that era's team
    // list has loaded. Once it's in, start the round with the fraction the toolbar rolled; a load
    // failure just drops the pending request. (Round-start body mirrors handleGo.)
    //
    React.useEffect(() => {
        if (pendingRandomFraction === null) return
        if (error) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the new era's team list finishing loading (or failing) is a legitimate effect
            setPendingRandomFraction(null)
            return
        }
        if (!teams || teams.length === 0) return

        const teamCount = teamCountForFraction(pendingRandomFraction, teams.length)
        const chosenTeams = pickRandomTeams(teams, teamCount)
        setPendingRandomFraction(null)
        setUnplacedAbbrevs(new Set(chosenTeams.map((team) => team.teamAbbrev)))
        setRoundTeamCount(teamCount)
        setGuesses([])
        setCompletedRound(null)
        setGoSeason(season)
        setIsRunning(true)
    }, [pendingRandomFraction, teams, error, season])

    // switching seasons swaps out the whole team list, so any in-progress round (built from the
    // previous season's teams) no longer makes sense - clear it and require a fresh "Go!". Adjusted
    // during render (React's recommended way to reset state when a prop-like value changes) rather
    // than in an effect, so it doesn't cost an extra render pass. `completedRound` is deliberately
    // left alone: a finished round's results stay on screen until the next "Go!", changing era or
    // not.
    const [prevSeason, setPrevSeason] = React.useState(season)
    if (season !== prevSeason) {
        setPrevSeason(season)
        setUnplacedAbbrevs(new Set())
        setIsRunning(false)
        setGuesses([])
        setGoSeason(null)
    }

    function handleDragStart(event: DragStartEvent) {
        setActiveTeamAbbrev(String(event.active.id))
    }

    function handleDragEnd(event: DragEndEvent) {
        // clear out the team abbreviation for the "team being dragged"
        setActiveTeamAbbrev(null)

        // figure out what the mouse was over when the drag ended
        const {active, over} = event
        if (!over) return
        const abbrev = String(active.id)
        const overId = String(over.id)

        // if we were over the unplaced bucket, this doesn't count as a guess
        if (overId === UNPLACED_TEAM_BUCKET_DROPPABLE_ID) {
            return
        }

        // dropping on the board only places the team if it lands on its own conference/division's
        // drop zone - any other division (or missing the board entirely) sends it back to the unplaced bucket
        const team = teams?.find((candidate) => candidate.teamAbbrev === abbrev)
        const isCorrectSlot = team !== undefined && overId === divisionDroppableId(team.conferenceName ?? 'NA', team.divisionName)

        // record the guess, which also updates the scoreboard. The board draws a drop zone for every
        // division any team is in, so the division dropped on is the one some team's id matches.
        const guessedDivision = teams?.find((candidate) => divisionDroppableId(candidate.conferenceName ?? 'NA', candidate.divisionName) === overId)?.divisionName
        const nextGuesses = team === undefined ? guesses : [...guesses, {
            guessNumber: guesses.length + 1,
            team,
            guessedDivision: guessedDivision ?? overId,
            correct: isCorrectSlot,
        }]
        setGuesses(nextGuesses)

        if (!isCorrectSlot) {
            return
        }

        // remove the active team abbrev from the list of unplaced teams
        const nextUnplacedAbbrevs = new Set(unplacedAbbrevs)
        nextUnplacedAbbrevs.delete(abbrev)
        setUnplacedAbbrevs(nextUnplacedAbbrevs)

        // if this drag was a successful placement of the last team tile, complete this round of quizzing!
        if (isRunning && nextUnplacedAbbrevs.size === 0) {
            setIsRunning(false)
            setCompletedRound({
                teamsSorted: roundTeamCount,
                guesses: nextGuesses,
            })
        }
    }

    const activeTeam = teams?.find((team) => team.teamAbbrev === activeTeamAbbrev) ?? null

    function handleGo(teamCount: number) {
        if (!teams) return
        const chosenTeams = pickRandomTeams(teams, teamCount)
        setUnplacedAbbrevs(new Set(chosenTeams.map((team) => team.teamAbbrev)))
        setRoundTeamCount(teamCount)
        setGuesses([])
        setCompletedRound(null)
        setGoSeason(season)
        setIsRunning(true)
    }

    // the toolbar has already rolled (and applied) the team-count fraction; roll the era here, then
    // let the effect above launch the round once the new era loads. "Show Team Names" is left as the
    // player set it.
    function handleRandomizeAndGo(fraction: TeamCountFraction) {
        setSeason(randomOf(validSeasonIds))
        setPendingRandomFraction(fraction)
    }

    return (
        <div className='h-full min-h-0 flex flex-col'>
            <div className='flex flex-row py-2 items-center'>
                {/* a container, so the toolbar's labels can shorten as it narrows */}
                <div className='w-1/3 mx-4 @container'>
                    <QuizToolbar
                        showTeamNames={showTeamNames}
                        onShowTeamNamesChange={setShowTeamNames}
                        onRandomizeAndGo={handleRandomizeAndGo}
                        onGo={handleGo}
                        totalTeams={teams?.length ?? 0}
                    />
                </div>
                <div className='w-2/3 mx-4 flex flex-row items-center'>
                    <EraSelect season={season} onSeasonChange={setSeason}/>
                </div>
            </div>
            <DndContext onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
                {/* exactly the space between the toolbar and the footer, and the one size container both panels'
                    cqh units resolve against - so cards come out the same size in each. A board that needs more
                    room than this scrolls here, not inside the board. */}
                <div className='flex-1 min-h-0 overflow-y-auto @container-[size]'>
                    {/* at least the full space above, taller when the board needs it; both panels stretch to it */}
                    <div className='min-h-full flex flex-row pb-[clamp(0.15rem,0.8cqh,0.5rem)]'>
                        {/* the bucket sits out of the flow so its own cards never make the row taller - it takes
                            whatever height the board gives the row and scrolls inside past that */}
                        <div className='w-1/3 min-w-0 mx-4 relative'>
                            <div className='absolute inset-0 @container'>
                                <UnplacedTeamBucket
                                    teams={teams ?? []}
                                    unplacedAbbrevs={unplacedAbbrevs}
                                    showTeamNames={showTeamNames}
                                    correctGuesses={correctGuesses}
                                    incorrectGuesses={incorrectGuesses}
                                    eraName={getSeasonEntry(season)?.name ?? season}
                                    eraDetail={getSeasonEntry(season)?.description ?? ''}
                                    results={completedRound}
                                />
                            </div>
                        </div>
                        <div className='w-2/3 min-w-0 mx-4 flex flex-col'>
                            <LeagueBoard teams={teams ?? []} goSeason={goSeason} unplacedAbbrevs={unplacedAbbrevs} showTeamNames={showTeamNames} isPending={isPending} error={error}/>
                        </div>
                    </div>
                </div>
                <DragOverlay>
                    {activeTeam ? <TeamInfoCardView info={activeTeam} showTeamNames={showTeamNames} dragOverlay/> : null}
                </DragOverlay>
            </DndContext>
        </div>
    )
}
