'use client'

import {QuizGuessesTable} from '@/components/QuizGuessesTable.tsx'
import type {QuizGuess} from '@/lib/quiz.ts'

type QuizResultsProps = {
    teamsSorted: number
    guesses: QuizGuess[]
}

function scoreTitle(scorePercent: number): string {
    if (scorePercent >= 90) return 'Fantastic Job!!!'
    if (scorePercent >= 75) return 'Good Job!'
    if (scorePercent >= 51) return 'Adequate Job'
    return 'Terrible Job'
}

// Shown in UnplacedTeamBucket below the scoreboard once a round is complete, in place of the
// bench. Every value is a snapshot of the round that was just played (passed down frozen), so
// fiddling with the era / team-count / show-names controls afterwards leaves it untouched - only
// the next "Go!" clears it. Sized in cqh/cqw units (see .quiz-results in index.css) to fit the
// bucket panel: the panel itself never scrolls, only the Guesses table inside it.
export function QuizResults({teamsSorted, guesses}: QuizResultsProps) {
    const correctGuesses = guesses.filter((guess) => guess.correct).length
    const scorePercent = Math.round((correctGuesses / guesses.length) * 100)

    return (
        <div className="quiz-results">
            <span className="quiz-results-title">{scoreTitle(scorePercent)}</span>
            <span className="quiz-results-line">
                You correctly sorted {teamsSorted} teams in {guesses.length} attempts
            </span>
            <span className="quiz-results-score-line">
                Your score <span className="quiz-results-score">{scorePercent}%</span>
            </span>
            <QuizGuessesTable guesses={guesses}/>
        </div>
    )
}
