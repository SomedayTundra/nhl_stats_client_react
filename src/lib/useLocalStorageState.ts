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
    raw: string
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
    React.useEffect(() => {
        deserializeRef.current = deserialize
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
