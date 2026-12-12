'use client'

import {useEffect, useMemo, useRef} from 'react'

import {FieldLabel} from '@/components/ui/field.tsx'
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '@/components/ui/select'
import {Tooltip, TooltipContent, TooltipTrigger} from '@/components/ui/tooltip'
import {useSeasonInfo} from '@/hooks/useSeasonInfo.ts'
import {buildAllSeasonIds, seasonIdToLabel} from '@/lib/season.ts'
import {useSelectTooltip} from '@/lib/useSelectTooltip.ts'

type SeasonSelectProps = {
    // the selected seasonId, e.g. '19951996' (empty string until the caller has resolved a default)
    value: string

    // who to tell when the selected season changes
    onChange: (seasonId: string) => void

    // the "Season:" label in front of the <Select>; the Standings and Chart pages go without (NHL-124)
    showLabel?: boolean
}

// a single wheel flick (especially on a trackpad) fires a burst of events; only step one entry
// per this window so one gesture doesn't skip across several seasons
const WHEEL_STEP_COOLDOWN_MS = 120

// (an optional "Season:" label) + (a <Select>)
//
// The Select holds one entry per playable season from 1942-43 through the current season (newest first).
//
// Callers are in charge of persisting and reacting to the selection, via SeasonSelectProps.onChange
//
export function SeasonSelect({value, onChange, showLabel = true}: SeasonSelectProps) {
    // useSeasonInfo returns either the season currently in progress, or the most recently completed season if today falls between seasons
    const {data: currentSeasonInfo} = useSeasonInfo()
    const latestSeasonId = currentSeasonInfo ? String(currentSeasonInfo.seasonId) : ''

    // before the lookup resolves, fall back to just the selected id so the control still shows the right thing
    const ids = useMemo(() => {
        return (latestSeasonId ? buildAllSeasonIds(latestSeasonId) : (value ? [value] : []))
    }, [latestSeasonId, value])

    // if the given value isn't a valid choice (e.g. stale localStorage from before the valid range changed,
    // or a corrupted manual edit) shows as nothing selected for the one render where that's true;
    // the effect below self-corrects the persisted value so everything downstream that reads it
    // recovers too, not just this control's display
    const isValidSeasonId = ids.includes(value)
    useEffect(() => {
        if (value && latestSeasonId && !isValidSeasonId) {
            onChange(ids[0])
        }
    }, [value, latestSeasonId, isValidSeasonId, onChange, ids])

    // latest-value refs so the wheel listener can be bound once instead of re-subscribed on every
    // step (the selection changes on each wheel tick)
    const wrapperRef = useRef<HTMLDivElement | null>(null)
    const openRef = useRef(false)
    const idsRef = useRef(ids)
    const valueRef = useRef(value)
    const onChangeRef = useRef(onChange)
    const lastStepAtRef = useRef(0)

    const {tooltipProps, onSelectOpenChange, onCloseAutoFocus} = useSelectTooltip()

    useEffect(() => {
        idsRef.current = ids
        valueRef.current = value
        onChangeRef.current = onChange
    })

    // native, non-passive wheel listener: React's synthetic onWheel is passive so it can't
    // preventDefault the page scroll. Acts only while the dropdown is closed and the pointer is
    // over the control - wheel down picks the next entry in the list, wheel up the previous.
    useEffect(() => {
        const wrapper = wrapperRef.current
        if (wrapper === null) {
            return
        }

        const handleWheel = (event: WheelEvent) => {
            if (openRef.current || Math.abs(event.deltaY) < 1) {
                return
            }
            event.preventDefault()

            if (event.timeStamp - lastStepAtRef.current < WHEEL_STEP_COOLDOWN_MS) {
                return
            }

            const seasonIds = idsRef.current
            const currentIndex = seasonIds.indexOf(valueRef.current)
            if (currentIndex === -1) {
                return
            }
            const step = event.deltaY > 0 ? 1 : -1
            const nextIndex = Math.min(Math.max(currentIndex + step, 0), seasonIds.length - 1)
            if (nextIndex !== currentIndex) {
                lastStepAtRef.current = event.timeStamp
                onChangeRef.current(seasonIds[nextIndex])
            }
        }

        wrapper.addEventListener('wheel', handleWheel, {passive: false})
        return () => wrapper.removeEventListener('wheel', handleWheel)
    }, [])

    return (
        <div ref={wrapperRef} className="flex flex-row items-center gap-2 shrink-0">
            {showLabel && <FieldLabel htmlFor="season-select" className="justify-start whitespace-nowrap">Season:</FieldLabel>}
            <Select
                value={isValidSeasonId ? value : ''}
                onValueChange={onChange}
                onOpenChange={(open) => {
                    openRef.current = open
                    onSelectOpenChange(open)
                }}
            >
                <Tooltip {...tooltipProps}>
                    {/* the tooltip wraps only the trigger, not the list: see useSelectTooltip */}
                    <TooltipTrigger asChild>
                        <div className="flex">
                            <SelectTrigger id="season-select" className="w-32">
                                <SelectValue/>
                            </SelectTrigger>
                        </div>
                    </TooltipTrigger>
                    <TooltipContent side="top">Mousewheel to browse through time</TooltipContent>
                </Tooltip>
                <SelectContent position='popper' onCloseAutoFocus={onCloseAutoFocus}>
                    {ids.map((id) => (
                        <SelectItem key={id} value={id}>
                            {seasonIdToLabel(id)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    )
}
