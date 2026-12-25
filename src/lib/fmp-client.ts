import { fetchFmpJson } from './fmp-http.js'
export { FmpUnavailableError } from './fmp-http.js'

export interface SymbolSearchResult {
  symbol: string
  name: string
  exchange: string | null
  currency: string | null
}

export interface MarketQuote {
  symbol: string
  price: number | null
  change: number | null
  changePercent: number | null
  currency: string | null
}

interface RawSymbolSearchItem {
  symbol: string
  name: string
  exchange: string | null
  currency: string | null
}

interface RawQuoteItem {
  symbol?: string
  price?: number | null
  change?: number | null
  changePercentage?: number | null
  changesPercentage?: number | null
  currency?: string | null
}

export async function searchSymbol(
  q: string,
  limit = 20
): Promise<SymbolSearchResult[]> {
  const raw = await fetchFmpJson<RawSymbolSearchItem[]>('/search-symbol', {
    query: q,
    limit: String(limit),
  })
  return raw.map((item) => ({
    symbol: item.symbol,
    name: item.name,
    exchange: item.exchange ?? null,
    currency: item.currency ?? null,
  }))
}

export async function getQuotes(symbols: string[]): Promise<MarketQuote[]> {
  if (symbols.length === 0) return []

  const results = await Promise.allSettled(
    symbols.map((symbol) => fetchFmpJson<RawQuoteItem[]>('/quote', { symbol }))
  )

  return results.flatMap((result) => {
    if (result.status === 'rejected') return []
    const item = result.value[0]
    if (!item?.symbol || typeof item.price !== 'number') return []
    const percentage = item.changePercentage ?? item.changesPercentage
    return [
      {
        symbol: item.symbol,
        price: item.price,
        change: typeof item.change === 'number' ? item.change : null,
        changePercent: typeof percentage === 'number' ? percentage / 100 : null,
        currency: item.currency ?? null,
      },
    ]
  })
}
