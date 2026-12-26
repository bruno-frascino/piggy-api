import 'dotenv/config'
import { sydneyCalendarDate } from '../lib/accounting-preview.js'

if (process.env.RUN_HISTORICAL_VALUATION_JOB !== '1')
  throw new Error('Historical valuation job is disabled')

const { runHistoricalValuationJob } =
  await import('../lib/historical-valuation-job.js')
const { prisma } = await import('../lib/prisma.js')

try {
  const today = sydneyCalendarDate(new Date())
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10)
  const from = process.env.HISTORICAL_VALUATION_FROM ?? yesterday
  const to = process.env.HISTORICAL_VALUATION_TO ?? from
  const result = await runHistoricalValuationJob({
    from,
    to,
    afterAccountId: process.env.HISTORICAL_VALUATION_AFTER,
    limit:
      process.env.HISTORICAL_VALUATION_LIMIT !== undefined
        ? Number(process.env.HISTORICAL_VALUATION_LIMIT)
        : undefined,
  })
  console.log(
    JSON.stringify({ job: 'historical-valuations', from, to, ...result })
  )
  if (result.failures.length || result.continuation) process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
