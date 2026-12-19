-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('PLANNING', 'ACTIVE', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'OTHER');

-- CreateEnum
CREATE TYPE "TransactionStatus" AS ENUM ('CONFIRMED', 'REVERSED');

-- CreateEnum
CREATE TYPE "PaymentSource" AS ENUM ('GROUP_FUND', 'PERSONAL');

-- CreateEnum
CREATE TYPE "ExpenseType" AS ENUM ('SHARED');

-- CreateEnum
CREATE TYPE "SplitType" AS ENUM ('EQUAL');

-- CreateEnum
CREATE TYPE "AdjustmentType" AS ENUM ('REFUND', 'CORRECTION');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('DRAFT', 'PREVIEW', 'FINALIZED', 'SETTLED');

-- CreateEnum
CREATE TYPE "SettlementParticipantStatus" AS ENUM ('PENDING', 'SETTLED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'REVERSE', 'FINALIZE', 'REOPEN');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "estimatedBudget" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'LKR',
    "contributionPerPerson" DECIMAL(14,2) NOT NULL,
    "status" "TripStatus" NOT NULL DEFAULT 'PLANNING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Participant" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Participant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contribution" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "description" TEXT,
    "status" "TransactionStatus" NOT NULL DEFAULT 'CONFIRMED',
    "idempotencyKey" TEXT NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "reversalReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "incurredAt" TIMESTAMP(3) NOT NULL,
    "paymentSource" "PaymentSource" NOT NULL,
    "paidById" TEXT,
    "expenseType" "ExpenseType" NOT NULL DEFAULT 'SHARED',
    "splitType" "SplitType" NOT NULL DEFAULT 'EQUAL',
    "notes" TEXT,
    "receiptUrl" TEXT,
    "status" "TransactionStatus" NOT NULL DEFAULT 'CONFIRMED',
    "idempotencyKey" TEXT NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "reversalReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialAdjustment" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "expenseId" TEXT,
    "contributionId" TEXT,
    "type" "AdjustmentType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settlement" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "status" "SettlementStatus" NOT NULL DEFAULT 'DRAFT',
    "totalExpensesSnapshot" DECIMAL(14,2),
    "groupCashSnapshot" DECIMAL(14,2),
    "rulesSnapshot" JSONB,
    "finalizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementParticipant" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "contributionSnapshot" DECIMAL(14,2) NOT NULL,
    "personalExpenseSnapshot" DECIMAL(14,2) NOT NULL,
    "expenseShare" DECIMAL(14,2) NOT NULL,
    "netBalance" DECIMAL(14,2) NOT NULL,
    "status" "SettlementParticipantStatus" NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "SettlementParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementPayment" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "senderId" TEXT,
    "receiverId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SettlementPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "tripId" TEXT,
    "actorId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" "AuditAction" NOT NULL,
    "oldValue" JSONB,
    "newValue" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "LoginAttempt_key_createdAt_idx" ON "LoginAttempt"("key", "createdAt");

-- CreateIndex
CREATE INDEX "Trip_organizerId_status_idx" ON "Trip"("organizerId", "status");

-- CreateIndex
CREATE INDEX "Trip_startDate_idx" ON "Trip"("startDate");

-- CreateIndex
CREATE INDEX "Participant_tripId_isActive_idx" ON "Participant"("tripId", "isActive");

-- CreateIndex
CREATE INDEX "Contribution_tripId_status_idx" ON "Contribution"("tripId", "status");

-- CreateIndex
CREATE INDEX "Contribution_participantId_idx" ON "Contribution"("participantId");

-- CreateIndex
CREATE INDEX "Contribution_tripId_paidAt_idx" ON "Contribution"("tripId", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "Contribution_tripId_idempotencyKey_key" ON "Contribution"("tripId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_tripId_name_key" ON "ExpenseCategory"("tripId", "name");

-- CreateIndex
CREATE INDEX "Expense_tripId_status_idx" ON "Expense"("tripId", "status");

-- CreateIndex
CREATE INDEX "Expense_tripId_incurredAt_idx" ON "Expense"("tripId", "incurredAt");

-- CreateIndex
CREATE INDEX "Expense_categoryId_idx" ON "Expense"("categoryId");

-- CreateIndex
CREATE INDEX "Expense_paidById_idx" ON "Expense"("paidById");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_tripId_idempotencyKey_key" ON "Expense"("tripId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "FinancialAdjustment_tripId_idx" ON "FinancialAdjustment"("tripId");

-- CreateIndex
CREATE INDEX "FinancialAdjustment_expenseId_idx" ON "FinancialAdjustment"("expenseId");

-- CreateIndex
CREATE INDEX "FinancialAdjustment_contributionId_idx" ON "FinancialAdjustment"("contributionId");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialAdjustment_tripId_idempotencyKey_key" ON "FinancialAdjustment"("tripId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Settlement_tripId_status_idx" ON "Settlement"("tripId", "status");

-- CreateIndex
CREATE INDEX "SettlementParticipant_participantId_idx" ON "SettlementParticipant"("participantId");

-- CreateIndex
CREATE UNIQUE INDEX "SettlementParticipant_settlementId_participantId_key" ON "SettlementParticipant"("settlementId", "participantId");

-- CreateIndex
CREATE INDEX "SettlementPayment_settlementId_idx" ON "SettlementPayment"("settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "SettlementPayment_settlementId_idempotencyKey_key" ON "SettlementPayment"("settlementId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "AuditLog_tripId_createdAt_idx" ON "AuditLog"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Participant" ADD CONSTRAINT "Participant_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contribution" ADD CONSTRAINT "Contribution_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contribution" ADD CONSTRAINT "Contribution_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_contributionId_fkey" FOREIGN KEY ("contributionId") REFERENCES "Contribution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementParticipant" ADD CONSTRAINT "SettlementParticipant_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementParticipant" ADD CONSTRAINT "SettlementParticipant_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementPayment" ADD CONSTRAINT "SettlementPayment_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementPayment" ADD CONSTRAINT "SettlementPayment_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementPayment" ADD CONSTRAINT "SettlementPayment_receiverId_fkey" FOREIGN KEY ("receiverId") REFERENCES "Participant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Data-integrity CHECK constraints (not expressible in Prisma schema)
-- ---------------------------------------------------------------------------
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_dates_check" CHECK ("endDate" >= "startDate");
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_amounts_check" CHECK ("estimatedBudget" >= 0 AND "contributionPerPerson" >= 0);
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');

-- Payments and expenses must be strictly positive; corrections to them are separate records.
ALTER TABLE "Contribution" ADD CONSTRAINT "Contribution_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "SettlementPayment" ADD CONSTRAINT "SettlementPayment_amount_positive" CHECK ("amount" > 0);

-- A personally paid expense must name its payer; a group-fund expense must not.
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_payer_matches_source" CHECK (
  ("paymentSource" = 'PERSONAL' AND "paidById" IS NOT NULL)
  OR ("paymentSource" = 'GROUP_FUND' AND "paidById" IS NULL)
);

-- A reversed row must record when it was reversed; a confirmed row must not.
ALTER TABLE "Contribution" ADD CONSTRAINT "Contribution_reversal_consistent" CHECK (
  ("status" = 'REVERSED') = ("reversedAt" IS NOT NULL)
);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_reversal_consistent" CHECK (
  ("status" = 'REVERSED') = ("reversedAt" IS NOT NULL)
);

-- An adjustment targets exactly one record. Refunds are positive; corrections are non-zero.
ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_single_target" CHECK (
  ("expenseId" IS NOT NULL AND "contributionId" IS NULL)
  OR ("expenseId" IS NULL AND "contributionId" IS NOT NULL)
);
ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_amount_check" CHECK (
  ("type" = 'REFUND' AND "amount" > 0) OR ("type" = 'CORRECTION' AND "amount" <> 0)
);

-- Settlement transfers need a distinct sender and receiver when both are people.
ALTER TABLE "SettlementPayment" ADD CONSTRAINT "SettlementPayment_distinct_parties" CHECK (
  "senderId" IS NULL OR "receiverId" IS NULL OR "senderId" <> "receiverId"
);

-- Only one live (non-settled) settlement per trip.
CREATE UNIQUE INDEX "Settlement_one_open_per_trip" ON "Settlement" ("tripId")
  WHERE "status" IN ('DRAFT', 'PREVIEW', 'FINALIZED');
