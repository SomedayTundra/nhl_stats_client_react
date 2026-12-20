import {useSyncExternalStore} from 'react'

// A stand-in for the parts of @clerk/react the settings sync uses, for unit tests:
// vi.mock('@clerk/react', () => import('@/test/fakeClerk.ts')). `accounts` plays Clerk's servers, holding each
// account's unsafeMetadata; signIn() and signOut() play the user. As with Clerk, a user object is a snapshot:
// reload() and update() answer with a new one, and update() replaces the whole unsafeMetadata.

export const accounts: Record<string, Record<string, unknown>> = {}

let current: FakeUser | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

export class FakeUser {
    id: string
    unsafeMetadata: Record<string, unknown>

    constructor(id: string) {
        this.id = id
        this.unsafeMetadata = structuredClone(accounts[id] ?? {})
    }

    async reload(): Promise<FakeUser> {
        await Promise.resolve()
        return this.refreshed()
    }

    async update({unsafeMetadata}: {unsafeMetadata: Record<string, unknown>}): Promise<FakeUser> {
        await Promise.resolve()
        accounts[this.id] = structuredClone(unsafeMetadata)
        return this.refreshed()
    }

    private refreshed(): FakeUser {
        const fresh = new FakeUser(this.id)
        if (current?.id === this.id) {
            current = fresh
            notify()
        }
        return fresh
    }
}

export function signIn(id: string) {
    current = new FakeUser(id)
    notify()
}

export function signOut() {
    current = null
    notify()
}

/** Forgets every account and signs out, for a test's clean start. */
export function resetClerk() {
    for (const id of Object.keys(accounts)) delete accounts[id]
    signOut()
}

export function useUser() {
    const user = useSyncExternalStore(
        (listener) => {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        () => current
    )
    return {isLoaded: true, isSignedIn: user !== null, user}
}
