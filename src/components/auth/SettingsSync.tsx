import * as React from 'react'
import {useUser} from '@clerk/react'
import {onLocalStorageWrite, readStoredSettings, SETTINGS_KEY_PREFIX, writeStoredSettings} from '@/lib/useLocalStorageState.ts'

type Settings = Record<string, string>
type UserResource = NonNullable<ReturnType<typeof useUser>['user']>

// where the settings sit in a signed-in user's Clerk unsafeMetadata: { [name without prefix]: raw stored string }.
// The raw strings go as they are because not every setting is stored as JSON (dates are bare ISO strings)
const METADATA_KEY = 'nhlStats'
// the signed-out settings, put aside while an account's are in use. Deliberately outside SETTINGS_KEY_PREFIX,
// like the owner key below, so neither is ever synced
const SIGNED_OUT_KEY = 'nhlStatsSync.signedOut'
// whose settings the SETTINGS_KEY_PREFIX keys hold: a Clerk user id, or absent for the signed-out ones
const OWNER_KEY = 'nhlStatsSync.owner'

// how long a run of changes (wheel turns, clicks) settles before it's saved to the account, as one save
const SAVE_DELAY = 600
// a tab coming back into view usually fires both visibilitychange and focus; one reload covers both
const RELOAD_THROTTLE_MS = 2000

function accountSettings(user: UserResource): Settings | undefined {
    const stored = user.unsafeMetadata[METADATA_KEY]
    if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) return undefined
    return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
}

function sameSettings(a: Settings, b: Settings): boolean {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every((key) => b[key] === a[key])
}

function readItem(key: string): string | null {
    try {
        return window.localStorage.getItem(key)
    } catch {
        return null
    }
}

function writeItem(key: string, value: string | null) {
    try {
        if (value === null) window.localStorage.removeItem(key)
        else window.localStorage.setItem(key, value)
    } catch {
        // storage we can't write: the settings just won't be put aside, as with any other setting
    }
}

function readSignedOut(): Settings | null {
    try {
        const parsed: unknown = JSON.parse(readItem(SIGNED_OUT_KEY) ?? 'null')
        return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Settings) : null
    } catch {
        return null
    }
}

/**
 * Keeps a signed-in user's NHL Stats settings (every `nhlStats.*` localStorage key: seasons, teams, dates, chart
 * and table options, the Jira page's filter and sort) on their Clerk account (`unsafeMetadata.nhlStats`), so they
 * follow the user to other browsers and devices (NHL-131). It works like the theme's ThemePreferenceSync:
 *
 * - On sign-in the account's settings win and are written here, where every mounted control picks them up. An
 *   account with none saved yet takes this browser's, and a setting the account lacks keeps this browser's value.
 * - The signed-out settings are put aside on sign-in and put back on sign-out, so signing in and out on a shared
 *   computer doesn't mix one person's settings with another's.
 * - Changes made here are saved to the account once they settle (SAVE_DELAY), and a change saved elsewhere is
 *   picked up when this tab comes back into view.
 *
 * The pages keep using useLocalStorageState as before: localStorage always holds the settings in use, so a reload
 * shows the account's from its first frame. Render it inside <ClerkProvider>.
 */
export default function SettingsSync() {
    const {isLoaded, user} = useUser()

    // the latest user object, for the callbacks below to save through without re-subscribing
    const userRef = React.useRef(user)
    React.useEffect(() => {
        userRef.current = user
    }, [user])

    // what the account is known to hold, and for which user
    const known = React.useRef<{userId: string; settings: Settings} | null>(null)
    const saveTimer = React.useRef<number | undefined>(undefined)
    const saving = React.useRef(false)
    // a change made while a save was in flight, to be saved once it lands
    const saveAgain = React.useRef(false)
    // saves started: a reload that overlaps one may answer with the settings from before it, so its answer is dropped
    const saveCount = React.useRef(0)

    const save = React.useCallback(async () => {
        if (saving.current) {
            saveAgain.current = true
            return
        }
        saving.current = true
        try {
            do {
                saveAgain.current = false
                const signedIn = userRef.current
                const account = known.current
                if (!signedIn || account?.userId !== signedIn.id) return
                const settings = readStoredSettings()
                if (sameSettings(settings, account.settings)) return

                saveCount.current += 1
                try {
                    // reload first so the save keeps what other ST apps and tabs have put in unsafeMetadata since
                    // (the theme's preferences, the dashboard's settings): update replaces the whole object
                    const fresh = await signedIn.reload()
                    await fresh.update({unsafeMetadata: {...fresh.unsafeMetadata, [METADATA_KEY]: settings}})
                    if (known.current?.userId === fresh.id) known.current = {userId: fresh.id, settings}
                } catch {
                    // not being able to save a setting shouldn't interrupt anything; the next change tries again
                }
            } while (saveAgain.current)
        } finally {
            saving.current = false
        }
    }, [])

    const scheduleSave = React.useCallback(() => {
        window.clearTimeout(saveTimer.current)
        saveTimer.current = window.setTimeout(() => {
            saveTimer.current = undefined
            void save()
        }, SAVE_DELAY)
    }, [save])
    React.useEffect(() => () => window.clearTimeout(saveTimer.current), [])

    // puts the account's settings in use here, then saves whatever the account lacked
    const applyAccount = React.useCallback(
        (userId: string, stored: Settings | undefined) => {
            known.current = {userId, settings: stored ?? {}}
            if (stored) writeStoredSettings(stored)
            scheduleSave()
        },
        [scheduleSave]
    )

    // sign-in and sign-out
    const userId = user?.id ?? null
    React.useEffect(() => {
        if (!isLoaded) return
        const owner = readItem(OWNER_KEY)
        const signedIn = userRef.current

        if (userId === null || !signedIn) {
            known.current = null
            window.clearTimeout(saveTimer.current)
            if (owner === null) return
            // an account's settings are in use: put the signed-out ones back
            const signedOut = readSignedOut()
            if (signedOut) writeStoredSettings(signedOut, {removeOthers: true})
            writeItem(SIGNED_OUT_KEY, null)
            writeItem(OWNER_KEY, null)
            return
        }

        if (known.current?.userId === userId) return
        if (owner === null) {
            // the signed-out settings are in use: put them aside before the account's replace them
            writeItem(SIGNED_OUT_KEY, JSON.stringify(readStoredSettings()))
        } else if (owner !== userId) {
            // another account's are in use (it was never seen signing out): back to the signed-out ones first
            const signedOut = readSignedOut()
            if (signedOut) writeStoredSettings(signedOut, {removeOthers: true})
        }
        writeItem(OWNER_KEY, userId)
        applyAccount(userId, accountSettings(signedIn))
    }, [isLoaded, userId, applyAccount])

    // this tab -> account: a setting changed by a control, or by the Jira page (from @somedaytundra/jira, which writes
    // localStorage itself without telling anyone, so any click or key press also checks for a change to save)
    React.useEffect(() => {
        if (userId === null) return
        const onWrite = (key: string) => {
            if (key.startsWith(SETTINGS_KEY_PREFIX)) scheduleSave()
        }
        const stopListening = onLocalStorageWrite(onWrite)
        window.addEventListener('click', scheduleSave, true)
        window.addEventListener('keyup', scheduleSave, true)
        return () => {
            stopListening()
            window.removeEventListener('click', scheduleSave, true)
            window.removeEventListener('keyup', scheduleSave, true)
        }
    }, [userId, scheduleSave])

    // account -> this tab: re-read the account whenever the tab comes back into view
    React.useEffect(() => {
        if (userId === null) return
        let lastReload = 0
        const refresh = () => {
            const signedIn = userRef.current
            if (!signedIn || document.visibilityState !== 'visible') return
            if (saving.current || saveTimer.current !== undefined) return
            if (Date.now() - lastReload < RELOAD_THROTTLE_MS) return
            lastReload = Date.now()
            const savesBefore = saveCount.current
            signedIn.reload().then(
                (fresh) => {
                    const account = known.current
                    if (saveCount.current !== savesBefore || saveTimer.current !== undefined || account?.userId !== fresh.id) return
                    // a change made here that hasn't been saved yet wins over the account's older settings
                    if (!sameSettings(readStoredSettings(), account.settings)) {
                        scheduleSave()
                        return
                    }
                    const stored = accountSettings(fresh)
                    if (stored && !sameSettings(stored, account.settings)) applyAccount(fresh.id, stored)
                },
                () => {
                    // a missed refresh just means waiting for the next one
                }
            )
        }
        document.addEventListener('visibilitychange', refresh)
        window.addEventListener('focus', refresh)
        return () => {
            document.removeEventListener('visibilitychange', refresh)
            window.removeEventListener('focus', refresh)
        }
    }, [userId, applyAccount, scheduleSave])

    return null
}
