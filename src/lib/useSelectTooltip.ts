import {useCallback, useRef, useState} from 'react'

// Wiring for a <Tooltip> on a <Select>'s trigger (NHL-121), so the tooltip is shut while the list is open and
// doesn't stick around after a choice is made. Wrap only the <SelectTrigger> in the <TooltipTrigger>, never the whole
// <Select>: React bubbles events through portals along the component tree, so the list's pointer and focus events
// would otherwise reach the tooltip trigger and keep reopening it, with no pointerleave ever arriving to close it.
//
// Spread `tooltipProps` onto the <Tooltip>, call `onSelectOpenChange` from the <Select>'s onOpenChange, and pass
// `onCloseAutoFocus` to its <SelectContent>.
//
// The chart's "More" menu breaks the wrap-only-the-trigger rule: its row tooltips wrap the whole row, select and all,
// so they can sit beside the menu. MenuRowTooltip (TeamStandingsChart.tsx) makes up for it by ignoring events that
// come from outside the row's own DOM, i.e. from the portalled list.
export type SelectTooltip = ReturnType<typeof useSelectTooltip>

export function useSelectTooltip() {
    const [tooltipOpen, setTooltipOpen] = useState(false)
    const selectOpenRef = useRef(false)
    const returningFocusRef = useRef(false)

    const onOpenChange = useCallback((open: boolean) => {
        setTooltipOpen(open && !selectOpenRef.current && !returningFocusRef.current)
    }, [])

    // Radix Select calls preventDefault on the trigger's pointerdown, which also skips the tooltip's own
    // close-on-press, so opening the list closes the tooltip here instead
    const onSelectOpenChange = useCallback((open: boolean) => {
        selectOpenRef.current = open
        if (open) {
            setTooltipOpen(false)
        }
    }, [])

    // as the list closes, Radix focuses the trigger again (right after calling this), and the tooltip opens on focus.
    // The pointer is wherever the chosen item was, so nothing would close it again: skip that one open. The focus
    // happens synchronously, so the flag only has to last until the next task.
    const onCloseAutoFocus = useCallback(() => {
        returningFocusRef.current = true
        setTimeout(() => {
            returningFocusRef.current = false
        }, 0)
    }, [])

    return {tooltipProps: {open: tooltipOpen, onOpenChange}, onSelectOpenChange, onCloseAutoFocus}
}
