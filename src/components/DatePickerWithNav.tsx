"use client"

import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Field } from "@/components/ui/field"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {addDays, format, subDays} from "date-fns"
import { CalendarIcon, ChevronFirstIcon, ChevronLastIcon, ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon } from "lucide-react"
import type {OnSelectHandler} from "react-day-picker"
import * as React from 'react'
import {useState} from 'react'

// the step buttons either side of the date. Disabled ones (at the season's first or last day) fade
// further than the Button default's 50%, so they read as unavailable rather than just quieter.
const NAV_BUTTON_CLASS = 'bg-st-accent-soft hover:bg-accent hover:text-accent-foreground disabled:opacity-30'

// how long a wing takes to slide out from under the date, or back under it
const WING_SLIDE_MS = 125

// the whole control rises above its neighbors while its wings are out (so the "from" picker's right
// wing covers the "to" picker rather than sliding under it), and only drops back once they've folded
const WINGS_GROUP_CLASS = 'group/wings relative z-0 flex items-center [transition:z-index_0s_linear_var(--wing-ms)]'
const WINGS_GROUP_OPEN_CLASS = 'hover:z-20 hover:[transition:z-index_0s] has-[:focus-visible]:z-20 has-[:focus-visible]:[transition:z-index_0s]'

// one side's folded nav buttons. Out (hover, or keyboard focus inside): slid into place and visible
// at once. Folded: slides back under the date, and only turns invisible once the slide is done
// (visibility's own transition is delayed by the slide's length). The backdrop is the page's own
// color (what the chart toolbar sits on), so the wing reads as part of the bar, not a floating card.
const WING_CLASS = [
    'absolute inset-y-0 z-0 flex items-center rounded-md bg-background',
    'invisible [transition:translate_var(--wing-ms)_ease-out,visibility_0s_linear_var(--wing-ms)]',
].join(' ')
// the date's corners square off on whichever side a wing is opening, so the two read as one bar
const DATE_BEFORE_WING_OPEN_CLASS = 'group-hover/wings:rounded-l-none group-has-[:focus-visible]/wings:rounded-l-none'
const DATE_AFTER_WING_OPEN_CLASS = 'group-hover/wings:rounded-r-none group-has-[:focus-visible]/wings:rounded-r-none'
const WING_OPEN_CLASS = [
    'group-hover/wings:visible group-hover/wings:translate-x-0 group-hover/wings:[transition:translate_var(--wing-ms)_ease-out,visibility_0s]',
    'group-has-[:focus-visible]/wings:visible group-has-[:focus-visible]/wings:translate-x-0 group-has-[:focus-visible]/wings:[transition:translate_var(--wing-ms)_ease-out,visibility_0s]',
].join(' ')

type DatePickerWithNavProps = {
    id: string
    date: Date
    setDate: (date:Date) => void
    tooltip: string
    // when set, days outside [minDate, maxDate] are disabled in the calendar and the -/+ nav
    // buttons clamp to (and disable at) these bounds, unless navMinDate/navMaxDate are tighter
    minDate?: Date
    maxDate?: Date
    // the bounds the nav buttons step within (and disable at), when tighter than minDate/maxDate. The
    // chart's locked time window uses them: its "from" can't step past the season's last day less the
    // window's width, while the calendar still offers every day and the page bounces the pick back
    navMinDate?: Date
    navMaxDate?: Date
    // NHL-113: the nav buttons fold away under the date and slide out, as tall as the date, on hover
    wings?: boolean
    // with wings, false keeps them folded away for good (the page found no room for them to open).
    // They're still laid out, invisibly, so the page can keep measuring whether they'd fit
    wingsCanOpen?: boolean
}

export default function DatePickerWithNav({id, date, setDate, tooltip, minDate, maxDate, navMinDate = minDate, navMaxDate = maxDate, wings = false, wingsCanOpen = true}: DatePickerWithNavProps) {
    const dateFormat = "MM-dd-yyyy";

    const [open, setOpen] = useState(false);

    // compare at day granularity via yyyy-MM-dd strings, so a Date's time-of-day / timezone can't
    // push an in-bounds day out (or vice versa)
    const dayKey = (d: Date) => format(d, "yyyy-MM-dd");
    const minKey = navMinDate ? dayKey(navMinDate) : undefined;
    const maxKey = navMaxDate ? dayKey(navMaxDate) : undefined;
    const currentKey = dayKey(date);

    const atOrBeforeMin = minKey !== undefined && currentKey <= minKey;
    const atOrAfterMax = maxKey !== undefined && currentKey >= maxKey;

    const clampToBounds = (d: Date): Date => {
        if (navMinDate && dayKey(d) < dayKey(navMinDate)) return navMinDate;
        if (navMaxDate && dayKey(d) > dayKey(navMaxDate)) return navMaxDate;
        return d;
    };

    const disabledDays = [
        ...(minDate ? [{ before: minDate }] : []),
        ...(maxDate ? [{ after: maxDate }] : []),
    ];

    const handleCalendarSelect: OnSelectHandler<Date | undefined> = (selected) => {
        setDate(selected ?? new Date());
        setOpen(false);
    };

    function goToFirstDay() {
        if (navMinDate) setDate(navMinDate)
    }

    function goToPreviousWeek() {
        setDate(clampToBounds(subDays(date, 7)))
    }

    function goToPreviousDay() {
        setDate(clampToBounds(subDays(date, 1)))
    }

    function goToNextDay() {
        setDate(clampToBounds(addDays(date, 1)))
    }

    function goToNextWeek() {
        setDate(clampToBounds(addDays(date, 7)))
    }

    function goToLastDay() {
        if (navMaxDate) setDate(navMaxDate)
    }

    type NavButton = { label: string, tooltip: string, icon: React.ReactNode, onClick: () => void, disabled: boolean }
    const before: NavButton[] = [
        {label: "First day", tooltip: "First day", icon: <ChevronFirstIcon/>, onClick: goToFirstDay, disabled: !navMinDate || atOrBeforeMin},
        {label: "Previous week", tooltip: "-1 week", icon: <ChevronsLeftIcon/>, onClick: goToPreviousWeek, disabled: atOrBeforeMin},
        {label: "Previous day", tooltip: "-1 day", icon: <ChevronLeftIcon/>, onClick: goToPreviousDay, disabled: atOrBeforeMin},
    ]
    const after: NavButton[] = [
        {label: "Next day", tooltip: "+1 day", icon: <ChevronRightIcon/>, onClick: goToNextDay, disabled: atOrAfterMax},
        {label: "Next week", tooltip: "+1 week", icon: <ChevronsRightIcon/>, onClick: goToNextWeek, disabled: atOrAfterMax},
        {label: "Last day", tooltip: "Last day", icon: <ChevronLastIcon/>, onClick: goToLastDay, disabled: !navMaxDate || atOrAfterMax},
    ]

    // the outermost button of each side takes the outer corner radius; every button between is square
    // in wings mode the buttons stretch to the date button's full height
    const renderButtons = (buttons: NavButton[], side: "before" | "after", fullHeight = false) => buttons.map((button, index) => {
        const outer = side === "before" ? index === 0 : index === buttons.length - 1
        const radius = outer ? (side === "before" ? "rounded-r-none" : "rounded-l-none") : "rounded-none"
        return (
            <Tooltip key={button.label}>
                <TooltipTrigger asChild>
                    <Button variant="outline" size="icon-xs" className={`${radius} ${NAV_BUTTON_CLASS} ${fullHeight ? "h-auto self-stretch" : ""}`} onClick={button.onClick} disabled={button.disabled} aria-label={button.label}>
                        {button.icon}
                    </Button>
                </TooltipTrigger>
                <TooltipContent side="top">{button.tooltip}</TooltipContent>
            </Tooltip>
        )
    })

    // a wing whose buttons are all greyed out (e.g. the "to" date already on the season's last day)
    // has nothing to offer, so it stays folded under the date instead of sliding out
    const beforeWingOpens = wings && wingsCanOpen && before.some((b) => !b.disabled)
    const afterWingOpens = wings && wingsCanOpen && after.some((b) => !b.disabled)

    const dateButton = (
        <Popover open={open} onOpenChange={setOpen}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                        <Button
                            variant="outline"
                            id={id}
                            // relative + z-10 so, in wings mode, folded wings tuck underneath it; while
                            // they're out its corners square off so it joins them as one bar
                            className={`relative z-10 justify-start select-none border-neutral-800 px-2.5 font-normal ${beforeWingOpens ? DATE_BEFORE_WING_OPEN_CLASS : ""} ${afterWingOpens ? DATE_AFTER_WING_OPEN_CLASS : ""}`}
                        >
                            <CalendarIcon />
                            {format(date, dateFormat)}
                        </Button>
                    </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent side="top">{tooltip}</TooltipContent>
            </Tooltip>
            <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                    mode="single"
                    defaultMonth={date}
                    selected={date}
                    onSelect={handleCalendarSelect}
                    numberOfMonths={1}
                    disabled={disabledDays.length ? disabledDays : undefined}
                    startMonth={minDate}
                    endMonth={maxDate}
                />
            </PopoverContent>
        </Popover>
    )

    // the first-day/last-day buttons are always rendered (just disabled while their bound is
    // unknown, e.g. while a newly picked season's dates are loading) so the control's width never
    // changes and the toolbar around it doesn't shift.
    //
    // wings (NHL-113): the nav buttons take no room of their own. Folded, each side sits
    // tucked under the date button; hovering the control (or tabbing into it) slides them out on
    // either side, over whatever is next to it, and leaving slides them back under. They stay
    // visible until the slide back has finished, then turn invisible so they can't be clicked or
    // hovered while folded.
    return (
        <Field className="w-auto flex-row items-center" orientation="horizontal">
            {wings ? (
                <div
                    data-wings-group
                    className={`${WINGS_GROUP_CLASS} ${beforeWingOpens || afterWingOpens ? WINGS_GROUP_OPEN_CLASS : ""}`}
                    style={{"--wing-ms": `${WING_SLIDE_MS}ms`} as React.CSSProperties}
                >
                    <div data-wing="before" className={`${WING_CLASS} ${beforeWingOpens ? WING_OPEN_CLASS : ""} right-full translate-x-full rounded-r-none`}>{renderButtons(before, "before", true)}</div>
                    {dateButton}
                    <div data-wing="after" className={`${WING_CLASS} ${afterWingOpens ? WING_OPEN_CLASS : ""} left-full -translate-x-full rounded-l-none`}>{renderButtons(after, "after", true)}</div>
                </div>
            ) : (
                <div className="flex items-center gap-0">
                    {renderButtons(before, "before")}
                    {dateButton}
                    {renderButtons(after, "after")}
                </div>
            )}
        </Field>
    )
}
