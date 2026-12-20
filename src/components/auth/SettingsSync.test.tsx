import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, test, vi} from 'vitest'

import SettingsSync from '@/components/auth/SettingsSync.tsx'
import {useLocalStorageState} from '@/lib/useLocalStorageState.ts'
import {accounts, resetClerk, signIn, signOut} from '@/test/fakeClerk.ts'

vi.mock('@clerk/react', () => import('@/test/fakeClerk.ts'))

// longer than SettingsSync's SAVE_DELAY, so a save it would make has been made
const SETTLE_MS = 900

// two settings as the pages keep them, and a control that changes one
function Controls() {
    const [season, setSeason] = useLocalStorageState<string>('nhlStats.season', 'default-season')
    const [teams] = useLocalStorageState<string[]>('nhlStats.selectedTeams', [])
    return (
        <div>
            <span data-testid='season'>{season}</span>
            <span data-testid='teams'>{teams.join(',') || '(none)'}</span>
            <button onClick={() => setSeason('20232024')}>pick</button>
        </div>
    )
}

function App() {
    return (
        <>
            <SettingsSync/>
            <Controls/>
        </>
    )
}

const season = () => screen.getByTestId('season').textContent
const teams = () => screen.getByTestId('teams').textContent
const saved = (userId: string) => (accounts[userId]?.nhlStats ?? {}) as Record<string, string>
const settle = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS))

beforeEach(() => {
    localStorage.clear()
    act(() => resetClerk())
})

afterEach(() => {
    cleanup()
    act(() => signOut())
})

test("first sign-in: an account with no settings takes this browser's, keeping the rest of its metadata", async () => {
    localStorage.setItem('nhlStats.season', '"20202021"')
    accounts.u1 = {preferences: {theme: 'aurora'}}
    render(<App/>)
    expect(season()).toBe('20202021')

    act(() => signIn('u1'))
    await waitFor(() => expect(saved('u1').season).toBe('"20202021"'))
    expect(accounts.u1.preferences).toEqual({theme: 'aurora'})
    expect(season()).toBe('20202021')
    expect(localStorage.getItem('nhlStatsSync.owner')).toBe('u1')
    expect(JSON.parse(localStorage.getItem('nhlStatsSync.signedOut')!).season).toBe('"20202021"')
})

test("the account's settings win on sign-in, and sign-out puts the signed-out ones back", async () => {
    localStorage.setItem('nhlStats.season', '"20202021"')
    accounts.u1 = {nhlStats: {season: '"19992000"', selectedTeams: '["MIN","DAL"]'}}
    render(<App/>)
    expect(teams()).toBe('(none)')

    act(() => signIn('u1'))
    await waitFor(() => expect(season()).toBe('19992000'))
    expect(teams()).toBe('MIN,DAL')

    act(() => signOut())
    await waitFor(() => expect(season()).toBe('20202021'))
    // a setting this browser didn't have while signed out goes back to its default
    expect(teams()).toBe('(none)')
    expect(localStorage.getItem('nhlStatsSync.owner')).toBeNull()
    expect(localStorage.getItem('nhlStatsSync.signedOut')).toBeNull()
    // and the account keeps its own
    expect(saved('u1').season).toBe('"19992000"')
})

test('a change made while signed in is saved to the account', async () => {
    accounts.u1 = {nhlStats: {season: '"19992000"'}, other: 1}
    render(<App/>)
    act(() => signIn('u1'))
    await waitFor(() => expect(season()).toBe('19992000'))

    fireEvent.click(screen.getByText('pick'))
    await waitFor(() => expect(saved('u1').season).toBe('"20232024"'))
    expect(accounts.u1.other).toBe(1)
})

test("a write the app isn't told about (the Jira page's) is saved after a click", async () => {
    accounts.u1 = {nhlStats: {season: '"19992000"'}}
    render(<App/>)
    act(() => signIn('u1'))
    await waitFor(() => expect(season()).toBe('19992000'))

    localStorage.setItem('nhlStats.jira.sorting', '{"id":"key"}')
    fireEvent.click(document.body)
    await waitFor(() => expect(saved('u1')['jira.sorting']).toBe('{"id":"key"}'))
})

test('a change saved on another device is picked up when the tab comes back into view', async () => {
    accounts.u1 = {nhlStats: {season: '"19992000"'}}
    render(<App/>)
    act(() => signIn('u1'))
    await waitFor(() => expect(season()).toBe('19992000'))
    await settle()

    accounts.u1 = {nhlStats: {season: '"20102011"'}}
    act(() => {
        window.dispatchEvent(new Event('focus'))
    })
    await waitFor(() => expect(season()).toBe('20102011'))
})

test("a reload while signed in keeps the account's settings and leaves the signed-out ones put aside", async () => {
    localStorage.setItem('nhlStats.season', '"19992000"')
    localStorage.setItem('nhlStatsSync.owner', 'u1')
    localStorage.setItem('nhlStatsSync.signedOut', JSON.stringify({season: '"20202021"'}))
    accounts.u1 = {nhlStats: {season: '"19992000"'}}
    act(() => signIn('u1'))
    render(<App/>)
    expect(season()).toBe('19992000')

    await settle()
    expect(JSON.parse(localStorage.getItem('nhlStatsSync.signedOut')!).season).toBe('"20202021"')
    act(() => signOut())
    await waitFor(() => expect(season()).toBe('20202021'))
})

test("switching straight to another account doesn't carry the first one's settings over", async () => {
    localStorage.setItem('nhlStats.season', '"20202021"')
    accounts.u1 = {nhlStats: {season: '"19992000"', selectedTeams: '["MIN"]'}}
    accounts.u2 = {nhlStats: {season: '"20102011"'}}
    render(<App/>)
    act(() => signIn('u1'))
    await waitFor(() => expect(teams()).toBe('MIN'))

    act(() => signIn('u2'))
    await waitFor(() => expect(season()).toBe('20102011'))
    expect(teams()).toBe('(none)')
    await settle()
    // the control's default may have been saved, but never u1's teams
    expect(saved('u2').selectedTeams ?? '[]').toBe('[]')
})
