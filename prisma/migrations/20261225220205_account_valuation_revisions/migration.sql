-- CreateTable
CREATE TABLE "account_valuation_revisions" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "valuationDate" DATE NOT NULL,
    "version" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "inventoryHash" TEXT NOT NULL,
    "openingStatementId" TEXT NOT NULL,
    "sourceFingerprint" TEXT NOT NULL,
    "auditNumber" INTEGER NOT NULL,
    "methodologyVersion" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_valuation_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "account_valuation_revisions_accountId_valuationDate_idx" ON "account_valuation_revisions"("accountId", "valuationDate");

-- CreateIndex
CREATE UNIQUE INDEX "account_valuation_revisions_accountId_valuationDate_version_key" ON "account_valuation_revisions"("accountId", "valuationDate", "version");

-- CreateIndex
CREATE UNIQUE INDEX "account_valuation_revisions_accountId_idempotencyKey_key" ON "account_valuation_revisions"("accountId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "account_valuation_revisions" ADD CONSTRAINT "account_valuation_revisions_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "trading_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
