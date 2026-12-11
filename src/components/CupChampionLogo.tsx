import * as React from 'react'
import {Link} from '@tanstack/react-router'
import nhlShield from '@/assets/nhl_logo.png'
import TeamLogo from '@/components/TeamLogo.tsx'
import {Tooltip, TooltipContent, TooltipTrigger} from '@/components/ui/tooltip'
import {usePlayoffs} from '@/hooks/usePlayoffs.ts'
import {useSeasonInfo} from '@/hooks/useSeasonInfo.ts'
import {inkRightInsetPx, measureLogoInk} from '@/lib/logoInk.ts'
import {cupFinalResult} from '@/lib/playoffBracket.ts'
import {useLocalStorageState, writeLocalStorageState} from '@/lib/useLocalStorageState.ts'
import type {PlayoffsMode} from '@/components/Playoffs.tsx'

// Every logo is drawn in the same fixed 56px slot (size-14 below), taller than the NHL shield
// (h-10) and inside the nav row's fixed h-15, so neither the nav bar's height nor the page links'
// positions move as seasons flip between crests of different shapes. Our 2x crests are squares
// with the art centered in them, so object-contain in a square slot puts every crest on the nav
// row's centerline.

// the tooltip's usual gap from its trigger (TooltipContent's default sideOffset)
const TIP_GAP_PX = 4

// the logo's link: the same fixed slot, plus a focus ring for keyboard users (no hover fill, so the
// crest looks the same as it did before it was a link)
const SLOT_LINK_CLASSES = 'flex size-14 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'

// NHL-92: the top-left of the nav bar shows whoever won the Cup in the season picked on the
// Standings and Chart pages (and Playoffs, which shares it), with a tooltip naming the champion and
// the final. A season still being played (or one with no decided final) shows the NHL shield.
//
// Either one links to the Playoffs page, which opens on the same shared season: in Bracket mode for
// a decided season, in Wildcard mode for one still being played.
export default function CupChampionLogo() {
    // the season the pages share; '' until one of them has resolved a default, which is the current season
    const [season] = useLocalStorageState<string>('nhlStats.season', '')
    const {data: currentSeasonInfo} = useSeasonInfo()
    const seasonId = season || (currentSeasonInfo ? String(currentSeasonInfo.seasonId) : '')

    // keepPrevious: while a newly picked season loads, keep the last crest up instead of flashing the shield
    const {data: playoffs} = usePlayoffs(seasonId, {keepPrevious: true})
    const result = cupFinalResult(playoffs)

    // how far the crest's visible art stops short of the slot's right edge, so the tooltip's arrow
    // points at the crest itself rather than at the transparent padding around it. Measured per
    // image as it loads (the src can move down TeamLogo's fallback chain); 0 when it can't be measured.
    const [loadedSrc, setLoadedSrc] = React.useState('')
    const [inset, setInset] = React.useState<{src: string, px: number} | null>(null)
    const handleLoad = (event: React.SyntheticEvent<HTMLImageElement>) => {
        const image = event.currentTarget
        const src = image.currentSrc || image.src
        const {clientWidth, clientHeight} = image
        setLoadedSrc(src)
        void measureLogoInk(src).then((ink) => {
            setInset({src, px: ink ? Math.max(0, inkRightInsetPx(ink, clientWidth, clientHeight)) : 0})
        })
    }
    const rightInsetPx = inset !== null && inset.src === loadedSrc ? inset.px : 0

    // stored before navigating, not through the hook's setter: Playoffs reads its mode as it mounts,
    // which is before a setter's write would land (see writeLocalStorageState)
    const openPlayoffsIn = (mode: PlayoffsMode) => () => {
        writeLocalStorageState<PlayoffsMode>('nhlStats.playoffs.mode', mode)
    }

    if (result === null) {
        return (
            <Link
                to='/nhl_playoffs'
                onClick={openPlayoffsIn('wildcard')}
                className={SLOT_LINK_CLASSES}
                aria-label="NHL logo: see this season's wildcard standings"
            >
                <img className='h-10 w-auto' src={nhlShield} alt=''/>
            </Link>
        )
    }

    const {champion, runnerUp} = result
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Link
                    to='/nhl_playoffs'
                    onClick={openPlayoffsIn('bracket')}
                    className={SLOT_LINK_CLASSES}
                    aria-label={`${champion.name}, Stanley Cup champions: see the playoff bracket`}
                >
                    <TeamLogo
                        className='size-14 object-contain'
                        logo={champion.logoFilename}
                        logoDark={champion.logoDarkFilename}
                        fallbackUrl={champion.logoFallbackUrl}
                        darkFallbackUrl={champion.logoDarkFallbackUrl}
                        size='2x'
                        alt=''
                        onLoad={handleLoad}
                    />
                </Link>
            </TooltipTrigger>
            <TooltipContent side='right' sideOffset={TIP_GAP_PX - rightInsetPx} className='text-left'>
                <div className='flex flex-col place-items-center whitespace-nowrap'>
                    <span>Stanley Cup Champions</span>
                    <div className='self-stretch border-t border-st-accent-ink/40'/>
                    <span>{champion.name}</span>
                    <span>Defeated the {runnerUp.commonName} {champion.wins}-{runnerUp.wins}</span>
                    <span>(click to see how)</span>
                </div>
            </TooltipContent>
        </Tooltip>
    )
}
