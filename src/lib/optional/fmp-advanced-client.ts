import { fetchFmpJson, FmpUnavailableError } from '../fmp-http.js'

export interface ScreenerCriteria {
  marketCapMoreThan?: number
  marketCapLowerThan?: number
  dividendMoreThan?: number
  dividendLowerThan?: number
  sector?: string
  industry?: string
  exchange?: string
  isEtf?: boolean
  isActivelyTrading?: boolean
  limit?: number
  page?: number
}

export interface ScreenerResult {
  symbol: string
  name: string
  exchange: string | null
  sector: string | null
  industry: string | null
  marketCap: number | null
  price: number | null
  lastAnnualDividend: number | null
  isEtf: boolean
  country: string | null
}

export interface HistoricalPriceBar {
  date: string
  high: number | null
  low: number | null
  close: number | null
}

export interface UpcomingDividend {
  symbol: string
  exDate: string
  paymentDate: string | null
  dividend: number
  yield: number | null
  frequency: string | null
}

interface RawScreenerItem {
  symbol: string
  companyName: string
  marketCap: number | null
  sector: string | null
  industry: string | null
  price: number | null
  lastAnnualDividend: number | null
  exchangeShortName: string | null
  country: string | null
  isEtf: boolean
}

interface RawHistoricalPriceBar {
  date?: string
  high?: number | null
  low?: number | null
  close?: number | null
}

interface RawHistoricalPriceResponse {
  historical?: RawHistoricalPriceBar[]
}

interface RawDividendCalendarItem {
  symbol: string
  date: string
  paymentDate: string | null
  dividend: number
  yield: number | null
  frequency: string | null
}

function advancedFetchJson<T>(
  path: string,
  params: Record<string, string>
): Promise<T> {
  if (process.env.FMP_ADVANCED_FEATURES_ENABLED !== 'true')
    throw new FmpUnavailableError('FMP advanced market data is disabled')
  return fetchFmpJson<T>(path, params)
}

function mapScreenerItem(item: RawScreenerItem): ScreenerResult {
  return {
    symbol: item.symbol,
    name: item.companyName,
    exchange: item.exchangeShortName ?? null,
    sector: item.sector ?? null,
    industry: item.industry ?? null,
    marketCap: item.marketCap ?? null,
    price: item.price ?? null,
    lastAnnualDividend: item.lastAnnualDividend ?? null,
    isEtf: Boolean(item.isEtf),
    country: item.country ?? null,
  }
}

export async function screenStocks(
  criteria: ScreenerCriteria
): Promise<ScreenerResult[]> {
  const params: Record<string, string> = {}
  if (criteria.marketCapMoreThan !== undefined) {
    params.marketCapMoreThan = String(criteria.marketCapMoreThan)
  }
  if (criteria.marketCapLowerThan !== undefined) {
    params.marketCapLowerThan = String(criteria.marketCapLowerThan)
  }
  if (criteria.dividendMoreThan !== undefined) {
    params.dividendMoreThan = String(criteria.dividendMoreThan)
  }
  if (criteria.dividendLowerThan !== undefined) {
    params.dividendLowerThan = String(criteria.dividendLowerThan)
  }
  if (criteria.sector) params.sector = criteria.sector
  if (criteria.industry) params.industry = criteria.industry
  if (criteria.exchange) params.exchange = criteria.exchange
  if (criteria.isEtf !== undefined) params.isEtf = String(criteria.isEtf)
  if (criteria.isActivelyTrading !== undefined) {
    params.isActivelyTrading = String(criteria.isActivelyTrading)
  }
  params.limit = String(criteria.limit ?? 50)
  params.page = String(criteria.page ?? 0)

  const raw = await advancedFetchJson<RawScreenerItem[]>(
    '/company-screener',
    params
  )
  return raw.map(mapScreenerItem)
}

export async function getHistoricalPrices(
  symbol: string,
  from: string,
  to: string
): Promise<HistoricalPriceBar[]> {
  const raw = await advancedFetchJson<
    RawHistoricalPriceResponse | RawHistoricalPriceBar[]
  >('/historical-price-eod/full', { symbol, from, to })
  const historical = Array.isArray(raw) ? raw : (raw.historical ?? [])

  return historical.map((bar) => ({
    date: bar.date ?? '',
    high: typeof bar.high === 'number' ? bar.high : null,
    low: typeof bar.low === 'number' ? bar.low : null,
    close: typeof bar.close === 'number' ? bar.close : null,
  }))
}

export async function getDividendsCalendar(
  from: string,
  to: string
): Promise<UpcomingDividend[]> {
  const raw = await advancedFetchJson<RawDividendCalendarItem[]>(
    '/dividends-calendar',
    { from, to }
  )
  return raw.map((item) => ({
    symbol: item.symbol,
    exDate: item.date,
    paymentDate: item.paymentDate ?? null,
    dividend: item.dividend,
    yield: item.yield ?? null,
    frequency: item.frequency ?? null,
  }))
}
