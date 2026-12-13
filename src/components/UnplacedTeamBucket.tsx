import {useDroppable} from '@dnd-kit/core'
import {TeamInfoCard} from '@/components/TeamInfoCard.tsx'
import {QuizResults} from '@/components/QuizResults.tsx'

import type {QuizGuess} from '@/lib/quiz.ts'
import type {TeamInfo} from '@/lib/teamGrouping.ts'

export const UNPLACED_TEAM_BUCKET_DROPPABLE_ID = 'unplaced-team-bucket'

export type QuizResultsSummary = {
    teamsSorted: number
    // every guess of the round, in order; the right/wrong counts come from these
    guesses: QuizGuess[]
}

type UnplacedTeamBucketProps = {
    teams: TeamInfo[]
    unplacedAbbrevs: Set<string>
    showTeamNames: boolean
    correctGuesses: number
    incorrectGuesses: number
    // the selected era's name and flavor text (SeasonEntry.description), the two lines above the scoreboard
    eraName: string
    eraDetail: string
    // a snapshot of the round that just finished: while set, it's shown below the scoreboard instead
    // of the bench, and it survives any control fiddling until the next "Go!"
    results: QuizResultsSummary | null
}

// a scoreboard's two-digit readout: 7 → "07"
function digits(count: number): string {
    return String(count).padStart(2, '0')
}

export function UnplacedTeamBucket({teams, unplacedAbbrevs, showTeamNames, correctGuesses, incorrectGuesses, eraName, eraDetail, results}: UnplacedTeamBucketProps) {
    const {setNodeRef, isOver} = useDroppable({id: UNPLACED_TEAM_BUCKET_DROPPABLE_ID})
    // rendered in `unplacedAbbrevs`'s own (insertion) order rather than `teams`' original order,
    // so a round's shuffled team set actually looks shuffled in the bucket instead of reverting
    // to whatever order the API returned them in
    const teamByAbbrev = new Map(teams.map((team) => [team.teamAbbrev, team]))
    const unplacedTeams = Array.from(unplacedAbbrevs, (abbrev) => teamByAbbrev.get(abbrev))
        .filter((team): team is TeamInfo => team !== undefined)

    return (
        <div className='unplaced-team-bucket-container h-full'>
            <div className='unplaced-team-bucket-content h-full flex flex-col'>
                {/* the scoreboard is always shown: the era and its flavor text, then Correct / Left / Wrong */}
                <div className='quiz-scoreboard-heading'>
                    <div className='quiz-scoreboard-era'>{eraName}</div>
                    {eraDetail && <div className='quiz-scoreboard-era-detail'>{eraDetail}</div>}
                    <div className='quiz-scoreboard'>
                        <div className='quiz-scoreboard-cell'>
                            <span className='quiz-scoreboard-label'><span className='quiz-scoreboard-dot quiz-scoreboard-dot-correct'/>Correct</span>
                            <span className='quiz-scoreboard-digits'>{digits(correctGuesses)}</span>
                        </div>
                        <div className='quiz-scoreboard-cell quiz-scoreboard-cell-main'>
                            <span className='quiz-scoreboard-label'>Left</span>
                            <span className='quiz-scoreboard-digits'>{digits(unplacedTeams.length)}</span>
                        </div>
                        <div className='quiz-scoreboard-cell'>
                            <span className='quiz-scoreboard-label'><span className='quiz-scoreboard-dot quiz-scoreboard-dot-incorrect'/>Wrong</span>
                            <span className='quiz-scoreboard-digits'>{digits(incorrectGuesses)}</span>
                        </div>
                    </div>
                    <h1 className='quiz-bench-label'>Bench</h1>
                </div>
                {results
                    ? <QuizResults {...results}/>
                    : <div
                        ref={setNodeRef}
                        className={`unplaced-team-bucket-drop-zone flex-1 min-h-0${isOver ? ' unplaced-team-bucket-drop-zone-drag-over' : ''}`}
                    >
                        {unplacedTeams.map((team) => <TeamInfoCard key={team.teamAbbrev} info={team} showTeamNames={showTeamNames}/>)}
                        {unplacedTeams.length === 0 && (
                            <p className='unplaced-team-bucket-empty'>Pick an era and press <strong>Go!</strong> to deal a round</p>
                        )}
                    </div>
                }
            </div>
        </div>
    );
}
