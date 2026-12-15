import {addDays, differenceInCalendarDays, subDays} from 'date-fns'

/**
 * How far the chart's "from"/"to" dates are pushed apart when the user moves one of them onto,
 * or past, the other.
 */
export const DATE_RANGE_NUDGE_DAYS = 7

export interface DateRange {
    from: Date
    to: Date
}

/**
 * True when the legal window is too short to hold a full nudge, in which case any collision just
 * spreads the range across the whole window.
 */
function windowShorterThanNudge(minDate: Date | undefined, maxDate: Date | undefined): minDate is Date {
    return minDate !== undefined && maxDate !== undefined &&
        differenceInCalendarDays(maxDate, minDate) < DATE_RANGE_NUDGE_DAYS
}

/**
 * The range that results from the user moving "from" to newFrom. From and to may never cross or
 * land on the same day, so if newFrom reaches currentTo, "to" is pushed out to a week past
 * newFrom. If that would push "to" past maxDate, "from" bounces back instead: "to" lands on
 * maxDate and "from" a week before it. If minDate..maxDate is shorter than a week, a collision
 * makes the range the whole window.
 */
export function rangeAfterFromMove(newFrom: Date, currentTo: Date, minDate?: Date, maxDate?: Date): DateRange {
    if (differenceInCalendarDays(currentTo, newFrom) > 0) {
        return {from: newFrom, to: currentTo}
    }
    if (windowShorterThanNudge(minDate, maxDate)) {
        return {from: minDate, to: maxDate!}
    }
    const pushedTo = addDays(newFrom, DATE_RANGE_NUDGE_DAYS)
    if (maxDate && differenceInCalendarDays(pushedTo, maxDate) > 0) {
        return {from: subDays(maxDate, DATE_RANGE_NUDGE_DAYS), to: maxDate}
    }
    return {from: newFrom, to: pushedTo}
}

/**
 * The mirror of rangeAfterFromMove: the user moved "to" to newTo. If it reaches currentFrom,
 * "from" is pushed back to a week before newTo, unless that would push it before minDate, in
 * which case "from" lands on minDate and "to" a week after it.
 */
export function rangeAfterToMove(newTo: Date, currentFrom: Date, minDate?: Date, maxDate?: Date): DateRange {
    if (differenceInCalendarDays(newTo, currentFrom) > 0) {
        return {from: currentFrom, to: newTo}
    }
    if (windowShorterThanNudge(minDate, maxDate)) {
        return {from: minDate, to: maxDate!}
    }
    const pushedFrom = subDays(newTo, DATE_RANGE_NUDGE_DAYS)
    if (minDate && differenceInCalendarDays(minDate, pushedFrom) > 0) {
        return {from: minDate, to: addDays(minDate, DATE_RANGE_NUDGE_DAYS)}
    }
    return {from: pushedFrom, to: newTo}
}

/**
 * A locked window's width in days, shrunk to minDate..maxDate when that's narrower, so it always
 * fits.
 */
export function fittedLockedDays(lockedDays: number, minDate?: Date, maxDate?: Date): number {
    if (minDate && maxDate) {
        return Math.max(1, Math.min(lockedDays, differenceInCalendarDays(maxDate, minDate)))
    }
    return lockedDays
}

/**
 * The locked window (lockedDays wide) whose "from" is newFrom. A window that would run past either
 * bound bounces back to sit against it: past maxDate, "to" lands on maxDate and "from" lockedDays
 * before it; before minDate, "from" lands on minDate and "to" lockedDays after it. If
 * minDate..maxDate is narrower than lockedDays, the window is the whole of it.
 */
export function lockedRangeFrom(newFrom: Date, lockedDays: number, minDate?: Date, maxDate?: Date): DateRange {
    const days = fittedLockedDays(lockedDays, minDate, maxDate)
    if (maxDate && differenceInCalendarDays(addDays(newFrom, days), maxDate) > 0) {
        return {from: subDays(maxDate, days), to: maxDate}
    }
    if (minDate && differenceInCalendarDays(minDate, newFrom) > 0) {
        return {from: minDate, to: addDays(minDate, days)}
    }
    return {from: newFrom, to: addDays(newFrom, days)}
}

/** The mirror of lockedRangeFrom: the locked window whose "to" is newTo, with the same bouncing. */
export function lockedRangeTo(newTo: Date, lockedDays: number, minDate?: Date, maxDate?: Date): DateRange {
    return lockedRangeFrom(subDays(newTo, fittedLockedDays(lockedDays, minDate, maxDate)), lockedDays, minDate, maxDate)
}
