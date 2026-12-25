import YahooFinance from 'yahoo-finance2'
import { AccountingDecimal } from './accounting-values.js'
import { sydneyCalendarDate } from './accounting-preview.js'
import {
  asxTradingSession,
  ASX_CALENDAR_VERSION,
} from './asx-trading-calendar.js'

const yahoo = new YahooFinance()

export class ValuationQuoteUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Valuation Quote Unavailable'
  }
}

export interface AsxQuoteObservation {
  symbol: string
  currency: 'AUD'
  exchange: 'ASX'
  source: 'YAHOO'
  sourceUrl: string
  price: string
  observedAt: string
  retrievedAt: string
  sessionDate: string
  providerMarketState: string
  freshness:
    | 'CURRENT'
    | 'STALE'
    | 'SESSION_CLOSE_UNVERIFIED'
    | 'MARKET_TRANSITION'
    | 'CALENDAR_UNAVAILABLE'
  calendarVersion: typeof ASX_CALENDAR_VERSION
}

export function assessAsxQuote(
  observation: AsxQuoteObservation,
  now: Date
): AsxQuoteObservation {
  const session = asxTradingSession(now)
  const observed = new Date(observation.observedAt)
  const age = now.getTime() - observed.getTime()
  if (!Number.isFinite(age) || age < 0)
    throw new ValuationQuoteUnavailableError(
      'ASX quote has an invalid or future observation time.'
    )
  const observedSession = asxTradingSession(observed)
  const freshness: AsxQuoteObservation['freshness'] =
    session.state === 'CALENDAR_UNAVAILABLE' ||
    observedSession.state === 'CALENDAR_UNAVAILABLE'
      ? 'CALENDAR_UNAVAILABLE'
      : session.state === 'TRANSITION'
        ? 'MARKET_TRANSITION'
        : session.state === 'CLOSED'
          ? 'SESSION_CLOSE_UNVERIFIED'
          : observation.providerMarketState !== 'REGULAR' ||
              observedSession.state !== 'OPEN' ||
              observation.sessionDate !== session.date ||
              age > 20 * 60 * 1000
            ? 'STALE'
            : 'CURRENT'
  return { ...observation, freshness }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

export async function getAsxValuationQuote(
  symbol: string,
  signal: globalThis.AbortSignal = globalThis.AbortSignal.timeout(5000)
): Promise<AsxQuoteObservation> {
  if (!/^[A-Z0-9]{1,12}\.AX$/.test(symbol))
    throw new ValuationQuoteUnavailableError(
      'ASX valuation requires an exact .AX symbol.'
    )
  if (signal.aborted)
    throw new ValuationQuoteUnavailableError(
      'ASX quote retrieval deadline exceeded.'
    )
  let raw: unknown
  try {
    raw = await yahoo.quote(
      symbol,
      {},
      {
        fetchOptions: { signal },
      }
    )
  } catch (error: unknown) {
    if (
      !(error instanceof Error) ||
      (![
        'HTTPError',
        'FailedYahooValidationError',
        'AbortError',
        'TimeoutError',
      ].includes(error.name) &&
        !(error instanceof TypeError && error.message === 'fetch failed'))
    )
      throw error
    throw new ValuationQuoteUnavailableError(
      `Yahoo ASX quote request failed (${error.name}).`
    )
  }
  const retrievedAt = new Date()
  if (
    !record(raw) ||
    raw.symbol !== symbol ||
    raw.exchange !== 'ASX' ||
    raw.currency !== 'AUD' ||
    raw.exchangeTimezoneName !== 'Australia/Sydney' ||
    typeof raw.marketState !== 'string' ||
    (raw.quoteType !== 'EQUITY' && raw.quoteType !== 'ETF') ||
    !(raw.regularMarketTime instanceof Date) ||
    !Number.isFinite(raw.regularMarketTime.getTime()) ||
    typeof raw.regularMarketPrice !== 'number' ||
    !Number.isFinite(raw.regularMarketPrice) ||
    raw.regularMarketPrice <= 0
  )
    throw new ValuationQuoteUnavailableError(
      'ASX quote identity, currency, price or observation timestamp could not be verified.'
    )
  const price = new AccountingDecimal(raw.regularMarketPrice).toFixed()
  return assessAsxQuote(
    {
      symbol,
      currency: 'AUD',
      exchange: 'ASX',
      source: 'YAHOO',
      sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`,
      price,
      observedAt: raw.regularMarketTime.toISOString(),
      retrievedAt: retrievedAt.toISOString(),
      sessionDate: sydneyCalendarDate(raw.regularMarketTime),
      providerMarketState: raw.marketState,
      freshness: 'STALE',
      calendarVersion: ASX_CALENDAR_VERSION,
    },
    retrievedAt
  )
}
