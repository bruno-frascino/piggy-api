import { AccountingDecimal } from './accounting-values.js'

export class KrakenQuoteUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Kraken Quote Unavailable'
  }
}

export interface KrakenQuoteObservation {
  symbol: string
  currency: 'AUD' | 'USD'
  exchange: 'KRAKEN'
  source: 'KRAKEN'
  sourceUrl: string
  price: string
  observedAt: string
  retrievedAt: string
  freshness: 'CURRENT' | 'STALE'
}

export function assessKrakenQuote(
  observation: KrakenQuoteObservation,
  now: Date
): KrakenQuoteObservation {
  const age = now.getTime() - new Date(observation.observedAt).getTime()
  if (!Number.isFinite(age) || age < 0)
    throw new KrakenQuoteUnavailableError(
      'Invalid or future Kraken trade timestamp.'
    )
  return {
    ...observation,
    freshness: age <= 20 * 60 * 1000 ? 'CURRENT' : 'STALE',
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function getKrakenValuationQuote(
  symbol: string,
  currency: 'AUD' | 'USD',
  signal: globalThis.AbortSignal = globalThis.AbortSignal.timeout(5000)
): Promise<KrakenQuoteObservation> {
  const match = /^([A-Z0-9]{1,20})-(AUD|USD)$/.exec(symbol)
  if (!match || match[2] !== currency)
    throw new KrakenQuoteUnavailableError(
      'Invalid Kraken market symbol or currency.'
    )
  if (signal.aborted)
    throw new KrakenQuoteUnavailableError('Kraken quote deadline exceeded.')
  const pair = `${match[1]}/${currency}`
  const url = new URL('https://api.kraken.com/0/public/Trades')
  url.searchParams.set('pair', pair)
  url.searchParams.set('assetVersion', '1')
  url.searchParams.set('count', '1')
  let response: Response
  try {
    response = await fetch(url, { signal })
  } catch (error: unknown) {
    if (
      !(error instanceof Error) ||
      (!['AbortError', 'TimeoutError'].includes(error.name) &&
        !(error instanceof TypeError && error.message === 'fetch failed'))
    )
      throw error
    throw new KrakenQuoteUnavailableError(
      `Kraken trade request failed (${error.name}).`
    )
  }
  if (!response.ok)
    throw new KrakenQuoteUnavailableError(
      `Kraken trade request returned HTTP ${response.status}.`
    )
  let data: unknown
  try {
    data = await response.json()
  } catch (error: unknown) {
    if (error instanceof SyntaxError)
      throw new KrakenQuoteUnavailableError('Invalid Kraken JSON response.')
    if (
      error instanceof Error &&
      ['AbortError', 'TimeoutError'].includes(error.name)
    )
      throw new KrakenQuoteUnavailableError(
        `Kraken trade response failed (${error.name}).`
      )
    throw error
  }
  const retrievedAt = new Date()
  if (
    !isRecord(data) ||
    !Array.isArray(data.error) ||
    data.error.length !== 0 ||
    !isRecord(data.result) ||
    Object.keys(data.result).some((key) => key !== pair && key !== 'last') ||
    !Array.isArray(data.result[pair]) ||
    data.result[pair].length !== 1
  )
    throw new KrakenQuoteUnavailableError(
      'Kraken response does not identify exactly one matching market trade.'
    )
  const trade: unknown = data.result[pair][0]
  if (
    !Array.isArray(trade) ||
    typeof trade[0] !== 'string' ||
    !/^\d+(?:\.\d+)?$/.test(trade[0]) ||
    typeof trade[2] !== 'number' ||
    !Number.isFinite(trade[2]) ||
    trade[2] <= 0
  )
    throw new KrakenQuoteUnavailableError(
      'Invalid Kraken trade price or timestamp.'
    )
  const price = new AccountingDecimal(trade[0])
  const observedAt = new Date(trade[2] * 1000)
  if (
    !price.isFinite() ||
    !price.gt(0) ||
    !Number.isFinite(observedAt.getTime())
  )
    throw new KrakenQuoteUnavailableError(
      'Invalid Kraken trade price or timestamp.'
    )
  return assessKrakenQuote(
    {
      symbol,
      currency,
      exchange: 'KRAKEN',
      source: 'KRAKEN',
      sourceUrl: 'https://api.kraken.com/0/public/Trades',
      price: price.toFixed(),
      observedAt: observedAt.toISOString(),
      retrievedAt: retrievedAt.toISOString(),
      freshness: 'STALE',
    },
    retrievedAt
  )
}
