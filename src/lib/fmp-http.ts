const FMP_BASE_URL =
  process.env.FMP_BASE_URL || 'https://financialmodelingprep.com/stable'
const REQUEST_TIMEOUT_MS = 5000

export class FmpUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FmpUnavailableError'
  }
}

function requireApiKey(): string {
  const apiKey = process.env.FMP_API_KEY
  if (!apiKey) {
    throw new FmpUnavailableError('FMP_API_KEY is not configured')
  }
  return apiKey
}

export async function fetchFmpJson<T>(
  path: string,
  params: Record<string, string>
): Promise<T> {
  const url = new URL(`${FMP_BASE_URL}${path}`)
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value)
  }
  url.searchParams.set('apikey', requireApiKey())

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) {
      throw new FmpUnavailableError(
        `FMP request failed with ${response.status}`
      )
    }
    return (await response.json()) as T
  } catch (error) {
    if (error instanceof FmpUnavailableError) throw error
    throw new FmpUnavailableError('FMP request failed or timed out')
  } finally {
    clearTimeout(timeout)
  }
}
