import express from 'express'
import type { NextFunction, Request, Response } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  findManyMock,
  findUniqueMock,
  findFirstMock,
  createMock,
  updateMock,
  deleteMock,
  positionCountMock,
  taxReportFindManyMock,
  snapshotCountMock,
  queryRawMock,
  cashLedgerFindUniqueMock,
  valuationMock,
} = vi.hoisted(() => ({
  findManyMock: vi.fn(),
  findUniqueMock: vi.fn(),
  findFirstMock: vi.fn(),
  createMock: vi.fn(),
  updateMock: vi.fn(),
  deleteMock: vi.fn(),
  positionCountMock: vi.fn(),
  taxReportFindManyMock: vi.fn(),
  snapshotCountMock: vi.fn(),
  queryRawMock: vi.fn(),
  cashLedgerFindUniqueMock: vi.fn(),
  valuationMock: vi.fn(),
}))

vi.mock('../middleware/auth.js', () => ({
  authenticateToken: (req: Request, _res: Response, next: NextFunction) => {
    req.user = { userId: 'u_1', email: 'alice@example.com' }
    next()
  },
}))

vi.mock('../lib/account-valuation.js', () => ({
  readLiveAccountValuation: valuationMock,
}))

vi.mock('../lib/prisma.js', () => {
  const db = {
    $queryRaw: queryRawMock,
    tradingAccount: {
      findMany: findManyMock,
      findUnique: findUniqueMock,
      findFirst: findFirstMock,
      create: createMock,
      update: updateMock,
      delete: deleteMock,
    },
    position: {
      count: positionCountMock,
    },
    taxReport: {
      findMany: taxReportFindManyMock,
    },
    portfolioSnapshot: {
      count: snapshotCountMock,
    },
    accountCashLedger: {
      findUnique: cashLedgerFindUniqueMock,
    },
  }
  return {
    prisma: {
      ...db,
      $transaction: (callback: (tx: typeof db) => unknown) => callback(db),
    },
  }
})

import accountsRouter from './accounts.js'

function createApp() {
  const app = express()
  app.use(express.json())
  app.use('/api/accounts', accountsRouter)
  app.use(
    (
      error: Error & { status?: number },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      res
        .status(error.status ?? 500)
        .json({ error: error.name, message: error.message })
    }
  )
  return app
}

describe('accounts controller', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    positionCountMock.mockResolvedValue(0)
    taxReportFindManyMock.mockResolvedValue([])
    snapshotCountMock.mockResolvedValue(12)
    queryRawMock.mockResolvedValue([{ id: 'a1' }])
    cashLedgerFindUniqueMock.mockResolvedValue(null)
  })

  it('returns an uncached account valuation', async () => {
    valuationMock.mockResolvedValue({
      accountId: 'a1',
      reportingCurrency: 'AUD',
      valuationDate: '2026-11-23',
      checkedAt: '2026-11-23T01:00:00Z',
      methodologyVersion: 'aud-live-account-valuation-v1',
      completeness: 'COMPLETE',
      holdings: [],
      cash: [],
      totalHoldingsAud: '0',
      totalCashAud: '0',
      totalValueAud: '0',
      issues: [],
      sourceFingerprint: 'a'.repeat(64),
    })

    const response = await request(createApp())
      .get('/api/accounts/a1/valuation')
      .set('Authorization', 'Bearer test')
      .expect(200)

    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.body.data.checkedAt).toBe('2026-11-23T01:00:00Z')
    expect(valuationMock).toHaveBeenCalledWith('u_1', 'a1')
  })

  it('surfaces incomplete source review as a conflict', async () => {
    valuationMock.mockRejectedValue(
      Object.assign(
        new Error(
          'Current account source and cash history must be complete before valuation'
        ),
        {
          name: 'Accounting Conflict',
          status: 409,
        }
      )
    )
    const response = await request(createApp()).get(
      '/api/accounts/a1/valuation'
    )
    expect(response.status).toBe(409)
    expect(response.body.error).toBe('Accounting Conflict')
  })

  it('lists accounts for authenticated user', async () => {
    findManyMock.mockResolvedValue([
      { id: 'a1', userId: 'u_1', name: 'Growth' },
      { id: 'a2', userId: 'u_1', name: 'Main' },
    ])

    const response = await request(createApp()).get('/api/accounts')

    expect(response.status).toBe(200)
    expect(response.body.success).toBe(true)
    expect(response.body.data).toHaveLength(2)
    expect(findManyMock).toHaveBeenCalledWith({
      where: { userId: 'u_1', status: 'ACTIVE' },
      orderBy: [{ name: 'asc' }],
    })
  })

  it('lists active and closed accounts when includeClosed=true', async () => {
    findManyMock.mockResolvedValue([{ id: 'a1', userId: 'u_1', name: 'Main' }])

    const response = await request(createApp()).get(
      '/api/accounts?includeClosed=true'
    )

    expect(response.status).toBe(200)
    expect(findManyMock).toHaveBeenCalledWith({
      where: { userId: 'u_1' },
      orderBy: [{ name: 'asc' }],
    })
  })

  it('returns existing account when name already exists', async () => {
    findUniqueMock.mockResolvedValue({ id: 'a1', userId: 'u_1', name: 'Main' })

    const response = await request(createApp())
      .post('/api/accounts')
      .send({ name: ' Main ' })

    expect(response.status).toBe(200)
    expect(response.body.data.name).toBe('Main')
    expect(createMock).not.toHaveBeenCalled()
  })

  it('reopens a closed account when creating with same name', async () => {
    findFirstMock.mockResolvedValue({ id: 'a1', status: 'CLOSED' })
    findUniqueMock.mockResolvedValue({
      id: 'a1',
      userId: 'u_1',
      name: 'Main',
      status: 'CLOSED',
    })
    updateMock.mockResolvedValue({
      id: 'a1',
      userId: 'u_1',
      name: 'Main',
      status: 'ACTIVE',
      closedAt: null,
    })

    const response = await request(createApp())
      .post('/api/accounts')
      .send({ name: 'Main' })

    expect(response.status).toBe(200)
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'a1' },
      data: {
        status: 'ACTIVE',
        closedAt: null,
      },
    })
    expect(createMock).not.toHaveBeenCalled()
  })

  it('creates account when name does not exist', async () => {
    findUniqueMock.mockResolvedValue(null)
    createMock.mockResolvedValue({ id: 'a2', userId: 'u_1', name: 'Income' })

    const response = await request(createApp())
      .post('/api/accounts')
      .send({ name: 'Income' })

    expect(response.status).toBe(201)
    expect(response.body.data.id).toBe('a2')
    expect(createMock).toHaveBeenCalledWith({
      data: {
        userId: 'u_1',
        name: 'Income',
        isDemo: false,
      },
    })
  })

  it('creates a demo account when isDemo is true', async () => {
    findUniqueMock.mockResolvedValue(null)
    createMock.mockResolvedValue({
      id: 'a9',
      userId: 'u_1',
      name: 'Practice',
      isDemo: true,
    })

    const response = await request(createApp())
      .post('/api/accounts')
      .send({ name: 'Practice', isDemo: true })

    expect(response.status).toBe(201)
    expect(response.body.data.isDemo).toBe(true)
    expect(createMock).toHaveBeenCalledWith({
      data: { userId: 'u_1', name: 'Practice', isDemo: true },
    })
  })

  it('rejects a non-boolean isDemo on create', async () => {
    const response = await request(createApp())
      .post('/api/accounts')
      .send({ name: 'Practice', isDemo: 'yes' })

    expect(response.status).toBe(400)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('returns validation error for empty name', async () => {
    const response = await request(createApp())
      .post('/api/accounts')
      .send({ name: '' })

    expect(response.status).toBe(400)
    expect(response.body.error).toBe('Validation Error')
  })

  it('deletes an empty account owned by user', async () => {
    findFirstMock.mockResolvedValue({ id: 'a2', name: 'Income' })
    deleteMock.mockResolvedValue({ id: 'a2' })

    const response = await request(createApp()).delete('/api/accounts/a2')

    expect(response.status).toBe(200)
    expect(deleteMock).toHaveBeenCalledWith({ where: { id: 'a2' } })
    expect(response.body.success).toBe(true)
  })

  it('deletes a position-free account that still has portfolio snapshots', async () => {
    findFirstMock.mockResolvedValue({ id: 'a2', name: 'Income' })
    deleteMock.mockResolvedValue({ id: 'a2' })

    const response = await request(createApp()).delete('/api/accounts/a2')

    expect(response.status).toBe(200)
    expect(snapshotCountMock).not.toHaveBeenCalled()
    expect(deleteMock).toHaveBeenCalledWith({ where: { id: 'a2' } })
  })

  it('returns 404 when deleting account not owned by user', async () => {
    findFirstMock.mockResolvedValue(null)

    const response = await request(createApp()).delete('/api/accounts/missing')

    expect(response.status).toBe(404)
    expect(response.body.message).toContain('Trading account not found')
  })

  it('returns 409 naming the position count when the account still has positions', async () => {
    findFirstMock.mockResolvedValue({ id: 'a2', name: 'Income' })
    positionCountMock.mockResolvedValue(3)

    const response = await request(createApp()).delete('/api/accounts/a2')

    expect(response.status).toBe(409)
    expect(response.body.message).toContain('still has 3 positions')
    expect(deleteMock).not.toHaveBeenCalled()
  })

  it('returns 409 naming the financial years when the account is used by tax reports', async () => {
    findFirstMock.mockResolvedValue({ id: 'a2', name: 'Income' })
    taxReportFindManyMock.mockResolvedValue([
      { financialYearLabel: '2023-24', accountsKey: 'a1,a2' },
      { financialYearLabel: '2024-25', accountsKey: 'a2' },
      { financialYearLabel: '2024-25', accountsKey: 'a1' },
    ])

    const response = await request(createApp()).delete('/api/accounts/a2')

    expect(response.status).toBe(409)
    expect(response.body.message).toContain('2023-24, 2024-25')
    expect(deleteMock).not.toHaveBeenCalled()
  })

  it('ignores tax reports scoped to other accounts', async () => {
    findFirstMock.mockResolvedValue({ id: 'a2', name: 'Income' })
    taxReportFindManyMock.mockResolvedValue([
      { financialYearLabel: '2024-25', accountsKey: 'a1,a3' },
    ])
    deleteMock.mockResolvedValue({ id: 'a2' })

    const response = await request(createApp()).delete('/api/accounts/a2')

    expect(response.status).toBe(200)
    expect(deleteMock).toHaveBeenCalledWith({ where: { id: 'a2' } })
  })

  it('deletes a demo account without checking positions or tax reports', async () => {
    findFirstMock.mockResolvedValue({ id: 'd1', name: 'Demo1', isDemo: true })
    positionCountMock.mockResolvedValue(5)
    taxReportFindManyMock.mockResolvedValue([
      { financialYearLabel: '2024-25', accountsKey: 'd1' },
    ])
    deleteMock.mockResolvedValue({ id: 'd1' })

    const response = await request(createApp()).delete('/api/accounts/d1')

    expect(response.status).toBe(200)
    expect(positionCountMock).not.toHaveBeenCalled()
    expect(taxReportFindManyMock).not.toHaveBeenCalled()
    expect(deleteMock).toHaveBeenCalledWith({ where: { id: 'd1' } })
  })

  it('still blocks deleting a non-demo account that has positions', async () => {
    findFirstMock.mockResolvedValue({ id: 'a2', name: 'Income', isDemo: false })
    positionCountMock.mockResolvedValue(1)

    const response = await request(createApp()).delete('/api/accounts/a2')

    expect(response.status).toBe(409)
    expect(deleteMock).not.toHaveBeenCalled()
  })

  it('closes account when no open positions remain', async () => {
    findFirstMock.mockResolvedValue({
      id: 'a2',
      name: 'Income',
      status: 'ACTIVE',
    })
    positionCountMock.mockResolvedValue(0)
    updateMock.mockResolvedValue({ id: 'a2', status: 'CLOSED' })

    const response = await request(createApp()).post('/api/accounts/a2/close')

    expect(response.status).toBe(200)
    expect(positionCountMock).toHaveBeenCalledWith({
      where: {
        accountId: 'a2',
        userId: 'u_1',
        voidedAt: null,
        status: { in: ['OPEN', 'PARTIAL'] },
      },
    })
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'a2' },
      data: {
        status: 'CLOSED',
        closedAt: expect.any(Date),
      },
    })
  })

  it('returns 409 when trying to close account with open positions', async () => {
    findFirstMock.mockResolvedValue({
      id: 'a2',
      name: 'Income',
      status: 'ACTIVE',
    })
    positionCountMock.mockResolvedValue(2)

    const response = await request(createApp()).post('/api/accounts/a2/close')

    expect(response.status).toBe(409)
    expect(response.body.message).toContain('Account still has open positions')
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('reopens a closed account explicitly', async () => {
    findFirstMock.mockResolvedValue({ id: 'a2' })
    updateMock.mockResolvedValue({ id: 'a2', status: 'ACTIVE', closedAt: null })

    const response = await request(createApp()).post('/api/accounts/a2/reopen')

    expect(response.status).toBe(200)
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'a2' },
      data: {
        status: 'ACTIVE',
        closedAt: null,
      },
    })
  })

  it('updates account name successfully', async () => {
    findFirstMock.mockResolvedValueOnce({ id: 'a2', name: 'OldName' })
    findFirstMock.mockResolvedValueOnce(null)
    updateMock.mockResolvedValue({ id: 'a2', userId: 'u_1', name: 'NewName' })

    const response = await request(createApp())
      .patch('/api/accounts/a2')
      .send({ name: 'NewName' })

    expect(response.status).toBe(200)
    expect(response.body.success).toBe(true)
    expect(response.body.data.name).toBe('NewName')
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'a2' },
      data: { name: 'NewName' },
    })
  })

  it('returns 404 when updating non-existent account', async () => {
    findFirstMock.mockResolvedValue(null)

    const response = await request(createApp())
      .patch('/api/accounts/missing')
      .send({ name: 'NewName' })

    expect(response.status).toBe(404)
    expect(response.body.message).toContain('Trading account not found')
  })

  it('returns 409 when updating to a name that already exists', async () => {
    findFirstMock.mockResolvedValueOnce({ id: 'a2', name: 'OldName' })
    findFirstMock.mockResolvedValueOnce({ id: 'a3' })

    const response = await request(createApp())
      .patch('/api/accounts/a2')
      .send({ name: 'ExistingName' })

    expect(response.status).toBe(409)
    expect(response.body.message).toContain(
      'An account with this name already exists'
    )
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('rejects attempts to change the immutable isDemo flag', async () => {
    const response = await request(createApp())
      .patch('/api/accounts/a2')
      .send({ name: 'NewName', isDemo: true })

    expect(response.status).toBe(400)
    expect(response.body.message).toContain('demo flag cannot be changed')
    expect(findFirstMock).not.toHaveBeenCalled()
    expect(updateMock).not.toHaveBeenCalled()
  })
})
