'use client'

import * as React from 'react'
import {CheckIcon, XIcon} from 'lucide-react'
import TeamLogo from '@/components/TeamLogo.tsx'
import type {QuizGuess} from '@/lib/quiz.ts'

type Column = {
    id: string
    header: string
    // a hover hint for headers that are only an abbreviation or blank
    title?: string
    // null for the crest column, which has nothing to sort by
    sortValue: ((guess: QuizGuess) => number | string) | null
    // which way a first click sorts: guess order and names read top-down, results right-first
    firstDesc?: boolean
}

const COLUMNS: Column[] = [
    {id: 'guessNumber', header: '#', title: 'Guess number', sortValue: (guess) => guess.guessNumber},
    {id: 'logo', header: '', title: 'Team logo', sortValue: null},
    {id: 'team', header: 'Team', sortValue: (guess) => guess.team.teamAbbrev},
    {id: 'division', header: 'Division', title: 'The division you dropped the team on', sortValue: (guess) => guess.guessedDivision},
    {id: 'result', header: 'Result', sortValue: (guess) => (guess.correct ? 1 : 0), firstDesc: true},
]

type Sorting = {id: string; desc: boolean}
const DEFAULT_SORTING: Sorting = {id: 'guessNumber', desc: false}

function sortGuesses(guesses: QuizGuess[], sorting: Sorting): QuizGuess[] {
    const sortValue = COLUMNS.find((column) => column.id === sorting.id)?.sortValue
    if (!sortValue) return guesses
    const direction = sorting.desc ? -1 : 1
    return [...guesses].sort((a, b) => {
        const av = sortValue(a)
        const bv = sortValue(b)
        const compared = typeof av === 'string' || typeof bv === 'string'
            ? String(av).localeCompare(String(bv))
            : av - bv
        // ties keep the order the guesses were made in, whichever way the column runs
        return compared !== 0 ? compared * direction : a.guessNumber - b.guessNumber
    })
}

// Every guess of a finished round, listed under the post-quiz summary (QuizResults). Sized in
// cqh units like the rest of .quiz-results; see .quiz-guesses in index.css. The table is the one
// part of the results that scrolls: its heading stays above it and its header row stays put.
export function QuizGuessesTable({guesses}: {guesses: QuizGuess[]}) {
    const [sorting, setSorting] = React.useState<Sorting>(DEFAULT_SORTING)

    const handleSort = (column: Column) => {
        setSorting((current) => current.id === column.id
            ? {id: column.id, desc: !current.desc}
            : {id: column.id, desc: column.firstDesc ?? false})
    }

    const headingId = React.useId()

    return (
        <section className='quiz-guesses-block' aria-labelledby={headingId}>
        <h2 id={headingId} className='quiz-guesses-caption'>Guesses</h2>
        <div className='quiz-guesses-scroller'>
        <table className='quiz-guesses' aria-labelledby={headingId}>
            <thead>
            <tr>
                {COLUMNS.map((column) => {
                    if (!column.sortValue) {
                        return <th key={column.id} title={column.title}><span className='sr-only'>{column.title}</span></th>
                    }
                    const sorted = sorting.id === column.id
                    return (
                        <th
                            key={column.id}
                            title={column.title}
                            aria-sort={sorted ? (sorting.desc ? 'descending' : 'ascending') : 'none'}
                        >
                            <button type='button' className='quiz-guesses-sort' onClick={() => handleSort(column)}>
                                {column.header}
                                {sorted ? (sorting.desc ? ' ▼' : ' ▲') : null}
                            </button>
                        </th>
                    )
                })}
            </tr>
            </thead>
            <tbody>
            {sortGuesses(guesses, sorting).map((guess) => (
                <tr key={guess.guessNumber}>
                    <td className='tabular-nums'>{guess.guessNumber}</td>
                    <td>
                        {/* the table sits on the team cards' pale ice in both themes, so the light crest, as on the cards */}
                        <TeamLogo logo={guess.team.logo} size='1x' alt={guess.team.teamName} className='quiz-guesses-logo'/>
                    </td>
                    <td title={guess.team.teamName}>{guess.team.teamAbbrev}</td>
                    <td>{guess.guessedDivision}</td>
                    <td>
                        {guess.correct
                            ? <CheckIcon className='quiz-guesses-icon quiz-guess-correct' aria-label='Correct' role='img'/>
                            : <XIcon className='quiz-guesses-icon quiz-guess-incorrect' aria-label='Incorrect' role='img'/>}
                    </td>
                </tr>
            ))}
            </tbody>
        </table>
        </div>
        </section>
    )
}
