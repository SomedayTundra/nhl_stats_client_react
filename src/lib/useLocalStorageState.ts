import * as React from 'react'

type LocalStorageOptions<T> = {
    serialize?: (value: T) => string
    deserialize?: (raw: string) => T
}

// fired on window whenever one hook instance writes its key, so other instances of the same key in
// this tab (the nav bar's Cup champion logo and the page's season picker, say) pick the new value up.
// The browser's own 'storage' event only reaches other tabs.
const SAME_TAB_WRITE_EVENT = 'nhlStats:localStorageWrite'

type SameTabWriteDetail = {
    key: string
    // null when the key was removed: instances go back to their default value
    raw: string | null
}

// every setting the app keeps lives under this prefix. SettingsSync (NHL-131) mirrors all of them to a
// signed-in user's Clerk account, so a new setting needs only a key that starts with it
export const SETTINGS_KEY_PREFIX = 'nhlStats.'

/** The settings currently stored here (`SETTINGS_KEY_PREFIX` keys), by name without the prefix, as raw stored strings. */
export function readStoredSettings(): Record<string, string> {
    const settings: Record<string, string> = {}
    try {
        for (let i = 0; i < window.localStorage.length; i++) {
            const key = window.localStorage.key(i)
            if (key === null || !key.startsWith(SETTINGS_KEY_PREFIX)) continue
            const raw = window.localStorage.getItem(key)
            if (raw !== null) settings[key.slice(SETTINGS_KEY_PREFIX.length)] = raw
        }
    } catch {
        // unreadable storage: nothing stored
    }
    return settings
}

/**
 * Stores `settings` (as readStoredSettings gives them) all at once, and with `removeOthers`, removes every
 * other stored setting, so mounted instances of a removed key go back to their default. Every instance of a
 * changed key picks the new value up in the same render.
 */
export function writeStoredSettings(settings: Record<string, string>, {removeOthers = false} = {}) {
    const current = readStoredSettings()
    for (const [name, raw] of Object.entries(settings)) {
        if (current[name] !== raw) writeRaw(SETTINGS_KEY_PREFIX + name, raw)
    }
    if (!removeOthers) return
    for (const name of Object.keys(current)) {
        if (!(name in settings)) removeRaw(SETTINGS_KEY_PREFIX + name)
    }
}

/** Calls `listener` with the key whenever this tab stores or removes a value through this module. */
export function onLocalStorageWrite(listener: (key: string) => void): () => void {
    const handle = (event: Event) => listener((event as CustomEvent<SameTabWriteDetail>).detail.key)
    window.addEventListener(SAME_TAB_WRITE_EVENT, handle)
    return () => window.removeEventListener(SAME_TAB_WRITE_EVENT, handle)
}

function readFromStorage<T>(key: string, defaultValue: T, deserialize: (raw: string) => T): T {
    try {
        const raw = window.localStorage.getItem(key)
        if (raw === null) return defaultValue
        return deserialize(raw)
    } catch {
        // if anything went wrong trying to fetch a locally-stored value, just give back the default value
        return defaultValue
    }
}

function defaultSerialize<T>(value: T): string {
    return JSON.stringify(value)
}

function defaultDeserialize<T>(raw: string): T {
    return JSON.parse(raw) as T
}

// stores an already-serialized value and tells this tab's hook instances using `key` about it
function writeRaw(key: string, raw: string) {
    try {
        window.localStorage.setItem(key, raw)
    } catch {
        // if we fail to save to local storage, no big deal, we have the default value to fall back on
    }
    window.dispatchEvent(new CustomEvent<SameTabWriteDetail>(SAME_TAB_WRITE_EVENT, {detail: {key, raw}}))
}

// removes a stored value and tells this tab's hook instances using `key` to go back to their default
function removeRaw(key: string) {
    try {
        window.localStorage.removeItem(key)
    } catch {
        // nothing to remove
    }
    window.dispatchEvent(new CustomEvent<SameTabWriteDetail>(SAME_TAB_WRITE_EVENT, {detail: {key, raw: null}}))
}

/**
 * Sets a useLocalStorageState value from outside the hook, right away: it's in localStorage before
 * this returns, so a page that mounts next reads it, and every mounted instance of `key` picks it
 * up. Use it where a click sets a value for the page it's about to open (the hook's own setter only
 * writes in an effect, after the next render, which a page mounting in that same render misses).
 */
export function writeLocalStorageState<T>(key: string, value: T, serialize: (value: T) => string = defaultSerialize) {
    let raw: string
    try {
        raw = serialize(value)
    } catch {
        return
    }
    writeRaw(key, raw)
}

/**
 * Same shape as React.useState, but the value is read from and written back to localStorage under `key`.
 *
 * This gives us a "cheap" way to make pages look the way we did when we left them, if we navigate away and back.
 *
 * Every instance using the same key in this tab stays in step: a write from one is picked up by the
 * others.
 */
export function useLocalStorageState<T>(
    key: string,
    defaultValue: T,
    options?: LocalStorageOptions<T>
): [T, React.Dispatch<React.SetStateAction<T>>] {
    const serialize = options?.serialize ?? defaultSerialize
    const deserialize = options?.deserialize ?? defaultDeserialize

    const [state, setState] = React.useState<T>(() => readFromStorage(key, defaultValue, deserialize))

    // the serialized form this instance last wrote or adopted. Comparing against it is what keeps
    // two instances from bouncing a value back and forth: a value that deserializes to a new object
    // (a Date, an array) still serializes to the same string, so it's never written or broadcast twice
    const lastRawRef = React.useRef<string | null>(null)

    // callers pass deserialize inline, so it's a new function every render; read it through a ref
    // rather than re-subscribing the listener below each time
    const deserializeRef = React.useRef(deserialize)
    // likewise the default (often a new Date or array each render), for when the key is removed
    const defaultValueRef = React.useRef(defaultValue)
    React.useEffect(() => {
        deserializeRef.current = deserialize
        defaultValueRef.current = defaultValue
    })

    React.useEffect(() => {
        let raw: string
        try {
            raw = serialize(state)
        } catch {
            return
        }
        if (raw === lastRawRef.current) {
            return
        }
        lastRawRef.current = raw
        writeRaw(key, raw)
    }, [key, state, serialize])

    React.useEffect(() => {
        const handleWrite = (event: Event) => {
            const {detail} = event as CustomEvent<SameTabWriteDetail>
            if (detail.key !== key || detail.raw === lastRawRef.current) {
                return
            }
            if (detail.raw === null) {
                // removed (SettingsSync putting the signed-out settings back): back to the default
                lastRawRef.current = null
                setState(defaultValueRef.current)
                return
            }
            try {
                const next = deserializeRef.current(detail.raw)
                lastRawRef.current = detail.raw
                setState(next)
            } catch {
                // a value this instance can't read: keep its own
            }
        }
        window.addEventListener(SAME_TAB_WRITE_EVENT, handleWrite)
        return () => window.removeEventListener(SAME_TAB_WRITE_EVENT, handleWrite)
    }, [key])

    return [state, setState]
}
