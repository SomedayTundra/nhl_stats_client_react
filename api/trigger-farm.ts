import { handleSchedule } from '@vercel/schedules'

// Vercel Schedules target (see "schedules" in vercel.json): starts the server repo's daily farm
// workflow via workflow_dispatch. GitHub's own `schedule` trigger is best-effort and was routinely
// firing 4-8 hours late; a dispatched run starts within a minute or so. farm.yml keeps its schedule
// as a later fallback, which is a no-op once this run has farmed the day.
//
// The `schedule/v1beta` trigger in vercel.json makes this function private: it has no public URL and
// only Vercel's scheduler can call it, so there's no secret to check. A run can occasionally be
// delivered twice, which is harmless: farm.yml runs one at a time and skips days already stored.
//
// Env (Vercel project, Production):
//   FARM_DISPATCH_TOKEN  - fine-grained GitHub PAT, nhl_stats_server_fastapi only, Actions: read/write

const DISPATCH_URL =
  'https://api.github.com/repos/SomedayTundra/nhl_stats_server_fastapi/actions/workflows/farm.yml/dispatches'

// handleSchedule ignores what the handler returns and answers 200, so a failure has to throw to show
// up as failed in the schedule's execution history. Vercel doesn't retry it.
export const POST = handleSchedule(async ({ name, executionId }) => {
  const token = process.env.FARM_DISPATCH_TOKEN
  if (!token) {
    throw new Error('FARM_DISPATCH_TOKEN is not set')
  }

  const response = await fetch(DISPATCH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'nhl-stats-client-vercel-schedule',
    },
    body: JSON.stringify({
      ref: 'main',
      // recorded by update_mongodb.py in farm_runs, so a run says where it came from
      inputs: {
        triggered_by: `vercel-schedule (${process.env.VERCEL_ENV ?? 'unknown env'}, ${process.env.VERCEL_REGION ?? 'unknown region'})`,
      },
    }),
  })

  // GitHub answers a successful dispatch with 204 No Content
  if (response.status !== 204) {
    throw new Error(`farm dispatch failed: ${response.status} ${await response.text()}`)
  }

  console.log(`farm dispatched by ${name}, run ${executionId}`)
})
