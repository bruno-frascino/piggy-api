import { sydneyCalendarDate } from './accounting-preview.js'
import {
  AccountingDecimal,
  isAccountingAmount,
  isAccountingCurrency,
  isAccountingDate,
} from './accounting-values.js'
import type { ValuationFxObservation } from './fx-rates.js'
import type { HistoricalAccountInventory } from './historical-account-inventory.js'
import {
  isRbaPublicationDay,
  rbaBusinessDaysBetween,
  RBA_CALENDAR_VERSION,
} from './rba-publication-calendar.js'

// Three bounded 38-digit inputs and an account-wide sum need more than 50 digits.
const ValuationDecimal = AccountingDecimal.clone({ precision: 120 })

export interface HistoricalPriceObservation {
  assetId: string
  symbol: string
  assetType: string
  exchangeCode: string
  currency: string
  price: string
  source: string
  sourceUrl: string
  observationDate: string
  observedAt: string
  retrievedAt: string
  priceKind: 'SESSION_CLOSE' | 'END_OF_DAY'
  priceBasis: 'UNADJUSTED' | 'ADJUSTED' | 'UNKNOWN'
  freshness: 'CURRENT' | 'STALE' | 'UNSUPPORTED'
}

export type HistoricalFxObservation = Pick<
  ValuationFxObservation,
  | 'currency'
  | 'source'
  | 'sourceUrl'
  | 'observationDate'
  | 'retrievedAt'
  | 'foreignUnitsPerAud'
  | 'rateToAud'
> & { calendarVersion: string }

export interface HistoricalValuationInputs {
  prices: HistoricalPriceObservation[]
  fx: HistoricalFxObservation[]
}

type FxIssueCode =
  | 'FX_MISSING'
  | 'FX_STALE'
  | 'FX_UNSUPPORTED'
  | 'FX_CALENDAR_UNAVAILABLE'

type IssueCode =
  | 'PRICE_MISSING'
  | 'PRICE_STALE'
  | 'PRICE_UNSUPPORTED'
  | FxIssueCode

interface Issue {
  code: IssueCode
  sourceId: string
}

function uniqueBy<T>(items: T[], key: (item: T) => string): Map<string, T> {
  const result = new Map<string, T>()
  for (const item of items) {
    const id = key(item)
    if (!id || result.has(id))
      throw new Error('Historical valuation contains duplicate or empty keys')
    result.set(id, item)
  }
  return result
}

function validTimestamp(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value
    ) &&
    isAccountingDate(value.slice(0, 10)) &&
    Number.isFinite(new Date(value).getTime())
  )
}

function validRetrieval(value: string, observationDate: string, now: Date) {
  if (!validTimestamp(value)) return false
  const date = new Date(value)
  return (
    date.getTime() <= now.getTime() &&
    sydneyCalendarDate(date) >= observationDate
  )
}

function validPriceTimes(observation: HistoricalPriceObservation, now: Date) {
  const observed = new Date(observation.observedAt)
  const retrieved = new Date(observation.retrievedAt)
  return (
    validTimestamp(observation.observedAt) &&
    sydneyCalendarDate(observed) === observation.observationDate &&
    observed.getTime() <= retrieved.getTime() &&
    validRetrieval(observation.retrievedAt, observation.observationDate, now)
  )
}

function validRbaRetrieval(observation: HistoricalFxObservation, now: Date) {
  if (
    !validRetrieval(observation.retrievedAt, observation.observationDate, now)
  )
    return false
  const retrieved = new Date(observation.retrievedAt)
  if (sydneyCalendarDate(retrieved) !== observation.observationDate) return true
  const hour = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(retrieved)
  return Number(hour) >= 16
}

function positiveAmount(value: string) {
  return isAccountingAmount(value) && new ValuationDecimal(value).gt(0)
}

/** Assesses caller-supplied historical FX, without authenticating its claimed source. */
export function assessHistoricalValuationFx(
  currency: string,
  date: string,
  observation: HistoricalFxObservation | undefined,
  now: Date
) {
  if (
    !isAccountingCurrency(currency) ||
    !Number.isFinite(now.getTime()) ||
    !isAccountingDate(date) ||
    date >= sydneyCalendarDate(now)
  )
    throw new Error(
      'Historical FX requires a currency and completed Sydney day'
    )
  if (currency === 'AUD')
    return {
      rateToAud: '1',
      observation: null,
      ageBusinessDays: null,
      problem: null,
    }
  let problem: FxIssueCode | null = null
  let ageBusinessDays: number | null = null
  if (!observation) {
    problem = 'FX_MISSING'
  } else if (
    observation.currency !== currency ||
    observation.source !== 'RBA' ||
    !observation.sourceUrl.trim() ||
    !isAccountingDate(observation.observationDate) ||
    observation.observationDate > date ||
    !validRbaRetrieval(observation, now) ||
    !positiveAmount(observation.foreignUnitsPerAud) ||
    !positiveAmount(observation.rateToAud) ||
    observation.calendarVersion !== RBA_CALENDAR_VERSION
  ) {
    problem = 'FX_UNSUPPORTED'
  } else {
    const publicationDay = isRbaPublicationDay(observation.observationDate)
    ageBusinessDays = rbaBusinessDaysBetween(observation.observationDate, date)
    if (publicationDay === null || ageBusinessDays === null)
      problem = 'FX_CALENDAR_UNAVAILABLE'
    else if (!publicationDay) problem = 'FX_UNSUPPORTED'
    else if (
      !new ValuationDecimal(
        new ValuationDecimal(1).div(observation.foreignUnitsPerAud).toFixed(12)
      ).eq(observation.rateToAud)
    )
      problem = 'FX_UNSUPPORTED'
    else if (ageBusinessDays > 3) problem = 'FX_STALE'
  }
  return {
    rateToAud: problem ? null : (observation?.rateToAud ?? null),
    observation: observation ?? null,
    ageBusinessDays,
    problem,
  }
}

/**
 * Internal calculation only. Callers must independently verify source entitlement,
 * price semantics and freshness; no historical price source is enabled here.
 */
export function calculateHistoricalAccountValuation(
  inventory: HistoricalAccountInventory,
  inputs: HistoricalValuationInputs,
  now: Date = new Date()
) {
  if (
    !Number.isFinite(now.getTime()) ||
    !isAccountingDate(inventory.date) ||
    inventory.date >= sydneyCalendarDate(now) ||
    inventory.boundary !== 'END_OF_DAY' ||
    inventory.timezone !== 'Australia/Sydney'
  )
    throw new Error('Historical valuation requires a completed Sydney day')
  if (
    !inventory.accountId ||
    !inventory.sourceFingerprint ||
    !inventory.openingStatementId ||
    !Number.isSafeInteger(inventory.auditNumber) ||
    inventory.auditNumber < 0
  )
    throw new Error('Historical inventory source identity is invalid')

  const prices = uniqueBy(inputs.prices, (price) => price.assetId)
  const fx = uniqueBy(inputs.fx, (observation) => observation.currency)
  uniqueBy(inventory.holdings, (holding) => holding.assetId)
  uniqueBy(inventory.cash, (balance) => balance.currency)
  const issues: Issue[] = []
  const assessedFx = new Map<
    string,
    {
      rateToAud: string | null
      observation: HistoricalFxObservation | null
      ageBusinessDays: number | null
      problem: IssueCode | null
    }
  >()

  function resolveFx(currency: string, sourceId: string) {
    let assessment = assessedFx.get(currency)
    if (!assessment) {
      assessment = assessHistoricalValuationFx(
        currency,
        inventory.date,
        fx.get(currency),
        now
      )
      assessedFx.set(currency, assessment)
    }
    if (assessment.problem) issues.push({ code: assessment.problem, sourceId })
    return {
      rateToAud: assessment.rateToAud,
      observation: assessment.observation,
      ageBusinessDays: assessment.ageBusinessDays,
    }
  }

  const holdings = inventory.holdings.map((holding) => {
    if (
      !holding.symbol ||
      !holding.assetType ||
      !holding.exchangeCode ||
      !isAccountingCurrency(holding.currency) ||
      !positiveAmount(holding.quantity) ||
      !Number.isSafeInteger(holding.positionCount) ||
      holding.positionCount < 1
    )
      throw new Error('Historical holding is invalid')
    const observation = prices.get(holding.assetId)
    let problem: IssueCode | null = null
    if (!observation) problem = 'PRICE_MISSING'
    else if (
      observation.symbol !== holding.symbol ||
      observation.assetType !== holding.assetType ||
      observation.exchangeCode !== holding.exchangeCode ||
      observation.currency !== holding.currency ||
      !observation.source.trim() ||
      !observation.sourceUrl.trim() ||
      !isAccountingDate(observation.observationDate) ||
      observation.observationDate > inventory.date ||
      !validPriceTimes(observation, now) ||
      !positiveAmount(observation.price) ||
      observation.priceBasis !== 'UNADJUSTED' ||
      !['SESSION_CLOSE', 'END_OF_DAY'].includes(observation.priceKind) ||
      !['CURRENT', 'STALE'].includes(observation.freshness)
    )
      problem = 'PRICE_UNSUPPORTED'
    else if (
      observation.observationDate < inventory.date ||
      observation.freshness === 'STALE'
    )
      problem = 'PRICE_STALE'
    if (problem) issues.push({ code: problem, sourceId: holding.assetId })
    const conversion = resolveFx(holding.currency, holding.assetId)
    const price = problem ? null : (observation?.price ?? null)
    return {
      ...holding,
      price,
      priceObservation: observation ?? null,
      fx: conversion,
      valueAud:
        price === null || conversion.rateToAud === null
          ? null
          : new ValuationDecimal(holding.quantity)
              .mul(price)
              .mul(conversion.rateToAud)
              .toFixed(12),
    }
  })

  const cash = inventory.cash.map((balance) => {
    if (
      !isAccountingCurrency(balance.currency) ||
      !isAccountingAmount(balance.amount)
    )
      throw new Error('Historical cash balance is invalid')
    const conversion = resolveFx(balance.currency, `cash:${balance.currency}`)
    return {
      ...balance,
      fx: conversion,
      valueAud:
        conversion.rateToAud === null
          ? null
          : new ValuationDecimal(balance.amount)
              .mul(conversion.rateToAud)
              .toFixed(12),
    }
  })
  const total = (values: Array<string | null>) =>
    values.every((value) => value !== null)
      ? values
          .reduce<
            InstanceType<typeof ValuationDecimal>
          >((sum, value) => (value === null ? sum : sum.plus(value)), new ValuationDecimal(0))
          .toFixed()
      : null
  const totalHoldingsAud = total(holdings.map((holding) => holding.valueAud))
  const totalCashAud = total(cash.map((balance) => balance.valueAud))
  return {
    accountId: inventory.accountId,
    date: inventory.date,
    boundary: inventory.boundary,
    timezone: inventory.timezone,
    sourceFingerprint: inventory.sourceFingerprint,
    openingStatementId: inventory.openingStatementId,
    auditNumber: inventory.auditNumber,
    reportingCurrency: 'AUD' as const,
    methodologyVersion: 'aud-historical-calculation-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    completeness:
      issues.length === 0 ? ('COMPLETE' as const) : ('INCOMPLETE' as const),
    holdings,
    cash,
    totalHoldingsAud,
    totalCashAud,
    totalValueAud:
      totalHoldingsAud === null || totalCashAud === null
        ? null
        : new ValuationDecimal(totalHoldingsAud).plus(totalCashAud).toFixed(),
    issues,
  }
}

export async function readHistoricalAccountValuation(
  userId: string,
  accountId: string,
  date: string,
  inputs: HistoricalValuationInputs
) {
  const { readHistoricalAccountInventory } =
    await import('./historical-account-inventory.js')
  const inventory = await readHistoricalAccountInventory(
    userId,
    accountId,
    date
  )
  return calculateHistoricalAccountValuation(inventory, inputs)
}
