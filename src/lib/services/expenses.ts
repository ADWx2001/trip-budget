import "server-only";
import { db } from "@/lib/db";
import { refundableAmount, type LedgerExpense } from "@/lib/finance/ledger";
import { formatMoney } from "@/lib/finance/format";
import { sum, ZERO, type Money } from "@/lib/finance/money";
import {
  DomainError, NeedsConfirmation, assertWritable, findOwnedTrip, isUniqueViolation, loadLedger, writeAudit,
} from "./core";

export interface ExpenseInput {
  description: string;
  categoryId: string;
  amount: Money;
  incurredAt: Date;
  paymentSource: "GROUP_FUND" | "PERSONAL";
  paidById?: string;
  notes?: string;
  receiptUrl?: string;
}

async function writable(organizerId: string, tripId: string) {
  const trip = await findOwnedTrip(tripId, organizerId);
  if (!trip) throw new DomainError("Trip not found.");
  assertWritable(trip);
  return trip;
}

/** Category and payer must belong to THIS trip: ids from the form are never trusted. */
async function validateRefs(tripId: string, input: ExpenseInput) {
  const category = await db.expenseCategory.findFirst({ where: { id: input.categoryId, tripId } });
  if (!category) throw new DomainError("Category not found on this trip.");
  if (input.paymentSource === "PERSONAL") {
    const payer = input.paidById ? await db.participant.findFirst({ where: { id: input.paidById, tripId, isActive: true } }) : null;
    if (!payer) throw new DomainError("Choose an active participant who paid.");
  }
}

/** Throws NeedsConfirmation if a group-fund expense would exceed available group cash. */
async function checkGroupCash(tripId: string, currency: string, delta: Money, confirmed: boolean) {
  if (confirmed) return;
  const ledger = await loadLedger(tripId);
  if (delta.greaterThan(ledger.groupCash)) {
    throw new NeedsConfirmation("This expense is more than the group cash currently available.", [
      `Available group cash: ${formatMoney(ledger.groupCash, currency)}`,
      `Expense (extra amount): ${formatMoney(delta, currency)}`,
      `Group cash after: ${formatMoney(ledger.groupCash.minus(delta), currency)}`,
    ]);
  }
}

export async function createExpense(organizerId: string, tripId: string, input: ExpenseInput & { idempotencyKey: string }, confirmed: boolean) {
  const trip = await writable(organizerId, tripId);

  const replay = await db.expense.findUnique({ where: { tripId_idempotencyKey: { tripId, idempotencyKey: input.idempotencyKey } } });
  if (replay) return { expense: replay, replayed: true };

  await validateRefs(tripId, input);
  if (input.paymentSource === "GROUP_FUND") await checkGroupCash(tripId, trip.currency, input.amount, confirmed);

  try {
    const expense = await db.$transaction(async (tx) => {
      const e = await tx.expense.create({
        data: {
          tripId, categoryId: input.categoryId, description: input.description, amount: input.amount,
          incurredAt: input.incurredAt, paymentSource: input.paymentSource,
          paidById: input.paymentSource === "PERSONAL" ? input.paidById : null,
          notes: input.notes, receiptUrl: input.receiptUrl, idempotencyKey: input.idempotencyKey,
        },
      });
      await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Expense", entityId: e.id, action: "CREATE", newValue: e });
      return e;
    });
    return { expense, replayed: false };
  } catch (err) {
    if (isUniqueViolation(err)) {
      const winner = await db.expense.findUniqueOrThrow({ where: { tripId_idempotencyKey: { tripId, idempotencyKey: input.idempotencyKey } } });
      return { expense: winner, replayed: true };
    }
    throw err;
  }
}

export async function updateExpense(organizerId: string, tripId: string, expenseId: string, input: ExpenseInput, confirmed: boolean) {
  const trip = await writable(organizerId, tripId);
  const existing = await db.expense.findFirst({ where: { id: expenseId, tripId } });
  if (!existing) throw new DomainError("Expense not found.");
  if (existing.status === "REVERSED") throw new DomainError("A reversed expense cannot be edited.");

  const refunds = await db.financialAdjustment.findMany({ where: { tripId, expenseId } });
  const adjustedTotal = sum(refunds.map((r) => (r.type === "REFUND" ? r.amount.negated() : r.amount)));
  if (input.amount.plus(adjustedTotal).isNegative()) {
    throw new DomainError("The amount cannot be lower than what has already been refunded.");
  }
  await validateRefs(tripId, input);

  if (input.paymentSource === "GROUP_FUND") {
    // Only the extra draw on group cash needs checking: undo the old effect first.
    const oldDraw = existing.paymentSource === "GROUP_FUND" ? existing.amount.plus(adjustedTotal) : ZERO;
    const extra = input.amount.plus(adjustedTotal).minus(oldDraw);
    if (extra.greaterThan(0)) await checkGroupCash(tripId, trip.currency, extra, confirmed);
  }

  return db.$transaction(async (tx) => {
    const e = await tx.expense.update({
      where: { id: expenseId },
      data: {
        categoryId: input.categoryId, description: input.description, amount: input.amount,
        incurredAt: input.incurredAt, paymentSource: input.paymentSource,
        paidById: input.paymentSource === "PERSONAL" ? input.paidById : null,
        notes: input.notes ?? null, receiptUrl: input.receiptUrl ?? null,
      },
    });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Expense", entityId: e.id, action: "UPDATE", oldValue: existing, newValue: e });
    return e;
  });
}

export async function reverseExpense(organizerId: string, tripId: string, expenseId: string, reason: string) {
  await writable(organizerId, tripId);
  await db.$transaction(async (tx) => {
    const res = await tx.expense.updateMany({
      where: { id: expenseId, tripId, status: "CONFIRMED" },
      data: { status: "REVERSED", reversedAt: new Date(), reversalReason: reason },
    });
    if (res.count === 0) throw new DomainError("Expense not found or already reversed.");
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Expense", entityId: expenseId, action: "REVERSE", oldValue: { status: "CONFIRMED" }, newValue: { status: "REVERSED", reason } });
  });
}

/**
 * A refund is its own FinancialAdjustment row; the expense keeps its original amount.
 * It cannot exceed what is still refundable, so an expense can never go negative.
 */
export async function recordRefund(
  organizerId: string, tripId: string, expenseId: string,
  input: { amount: Money; reason: string; idempotencyKey: string },
) {
  await writable(organizerId, tripId);

  const replay = await db.financialAdjustment.findUnique({ where: { tripId_idempotencyKey: { tripId, idempotencyKey: input.idempotencyKey } } });
  if (replay) return { adjustment: replay, replayed: true };

  try {
    const adjustment = await db.$transaction(async (tx) => {
      const expense = await tx.expense.findFirst({ where: { id: expenseId, tripId, status: "CONFIRMED" } });
      if (!expense) throw new DomainError("Expense not found or reversed.");
      const adjustments = await tx.financialAdjustment.findMany({ where: { tripId, expenseId }, select: { expenseId: true, type: true, amount: true } });
      const ledgerExpense: LedgerExpense = { id: expense.id, amount: expense.amount, paymentSource: expense.paymentSource, paidById: expense.paidById, status: expense.status };
      const remaining = refundableAmount(ledgerExpense, adjustments);
      if (input.amount.greaterThan(remaining)) {
        throw new DomainError(`Refund is more than the remaining refundable amount (${remaining.toFixed(2)}).`);
      }
      const adj = await tx.financialAdjustment.create({
        data: { tripId, expenseId, type: "REFUND", amount: input.amount, reason: input.reason, idempotencyKey: input.idempotencyKey },
      });
      await writeAudit(tx, { tripId, actorId: organizerId, entityType: "FinancialAdjustment", entityId: adj.id, action: "CREATE", newValue: adj });
      return adj;
    });
    return { adjustment, replayed: false };
  } catch (err) {
    if (isUniqueViolation(err)) {
      const winner = await db.financialAdjustment.findUniqueOrThrow({ where: { tripId_idempotencyKey: { tripId, idempotencyKey: input.idempotencyKey } } });
      return { adjustment: winner, replayed: true };
    }
    throw err;
  }
}

export async function createCategory(organizerId: string, tripId: string, name: string) {
  await writable(organizerId, tripId);
  const dup = await db.expenseCategory.findFirst({ where: { tripId, name: { equals: name, mode: "insensitive" } } });
  if (dup) throw new DomainError("A category with this name already exists.");
  return db.$transaction(async (tx) => {
    const c = await tx.expenseCategory.create({ data: { tripId, name } });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "ExpenseCategory", entityId: c.id, action: "CREATE", newValue: c });
    return c;
  });
}

export async function renameCategory(organizerId: string, tripId: string, categoryId: string, name: string) {
  await writable(organizerId, tripId);
  const existing = await db.expenseCategory.findFirst({ where: { id: categoryId, tripId } });
  if (!existing) throw new DomainError("Category not found.");
  const dup = await db.expenseCategory.findFirst({ where: { tripId, id: { not: categoryId }, name: { equals: name, mode: "insensitive" } } });
  if (dup) throw new DomainError("A category with this name already exists.");
  return db.$transaction(async (tx) => {
    const c = await tx.expenseCategory.update({ where: { id: categoryId }, data: { name } });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "ExpenseCategory", entityId: c.id, action: "UPDATE", oldValue: existing, newValue: c });
    return c;
  });
}
