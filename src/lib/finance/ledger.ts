import { allocateEqually, D, fromMinor, max0, sum, toMinor, ZERO, type Money } from "./money";

/**
 * The single source of truth for every trip total. Dashboard, reports and the
 * settlement engine must all call computeLedger(); nothing else may add up money.
 * Definitions: docs/ACCOUNTING_RULES.md. Pure function: no I/O, no clocks.
 */

export interface LedgerParticipant {
  id: string;
  fullName: string;
  isActive: boolean;
  joinedAt: Date;
}
export interface LedgerContribution {
  id: string;
  participantId: string;
  amount: Money;
  status: "CONFIRMED" | "REVERSED";
}
export interface LedgerExpense {
  id: string;
  amount: Money;
  paymentSource: "GROUP_FUND" | "PERSONAL";
  paidById: string | null;
  status: "CONFIRMED" | "REVERSED";
}
export interface LedgerAdjustment {
  expenseId: string | null;
  type: "REFUND" | "CORRECTION";
  /** REFUND: positive amount returned. CORRECTION: signed change to the expense amount. */
  amount: Money;
}
export interface LedgerInput {
  contributionPerPerson: Money;
  estimatedBudget: Money;
  participants: LedgerParticipant[];
  contributions: LedgerContribution[];
  expenses: LedgerExpense[];
  adjustments: LedgerAdjustment[];
}

export interface ParticipantLedger {
  id: string;
  fullName: string;
  isActive: boolean;
  expected: Money;
  paid: Money;
  outstanding: Money;
  overpaid: Money;
  personalPaid: Money;
  expenseShare: Money;
  /** contributions paid + personal expenses paid - equal expense share. */
  netBalance: Money;
}

export interface Ledger {
  participantCount: number;
  expectedCollection: Money;
  totalCollected: Money;
  totalOutstanding: Money;
  totalOverpaid: Money;
  totalExpenses: Money;
  groupFundedExpenses: Money;
  personalExpenses: Money;
  groupCash: Money;
  budgetRemaining: Money;
  participants: ParticipantLedger[];
  /** Effective (post-refund) amount of every CONFIRMED expense, keyed by expense id. */
  effectiveExpense: Map<string, Money>;
  reconciliation: { sumNetBalances: Money; groupCash: Money; difference: Money; ok: boolean };
}

/** Effective amount = original - refunds + signed corrections, for a CONFIRMED expense. */
export function effectiveExpenseAmount(expense: LedgerExpense, adjustments: LedgerAdjustment[]): Money {
  let amount = expense.amount;
  for (const adj of adjustments) {
    if (adj.expenseId !== expense.id) continue;
    amount = adj.type === "REFUND" ? amount.minus(adj.amount) : amount.plus(adj.amount);
  }
  return amount;
}

export function computeLedger(input: LedgerInput): Ledger {
  // Roster = active participants, in a deterministic order (joinedAt, then id) so the
  // rounding remainder always lands on the same people.
  const roster = input.participants
    .filter((p) => p.isActive)
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime() || a.id.localeCompare(b.id));

  const confirmedContributions = input.contributions.filter((c) => c.status === "CONFIRMED");
  const confirmedExpenses = input.expenses.filter((e) => e.status === "CONFIRMED");

  const effectiveExpense = new Map<string, Money>();
  for (const e of confirmedExpenses) effectiveExpense.set(e.id, effectiveExpenseAmount(e, input.adjustments));

  const totalCollected = sum(confirmedContributions.map((c) => c.amount));
  const totalExpenses = sum(effectiveExpense.values());
  const groupFundedExpenses = sum(
    confirmedExpenses.filter((e) => e.paymentSource === "GROUP_FUND").map((e) => effectiveExpense.get(e.id)!),
  );
  const personalExpenses = totalExpenses.minus(groupFundedExpenses);
  const groupCash = totalCollected.minus(groupFundedExpenses);

  const shares = roster.length > 0 ? allocateEqually(toMinor(totalExpenses), roster.length) : [];

  const participants: ParticipantLedger[] = roster.map((p, i) => {
    const paid = sum(confirmedContributions.filter((c) => c.participantId === p.id).map((c) => c.amount));
    const personalPaid = sum(
      confirmedExpenses
        .filter((e) => e.paymentSource === "PERSONAL" && e.paidById === p.id)
        .map((e) => effectiveExpense.get(e.id)!),
    );
    const expenseShare = fromMinor(shares[i]);
    return {
      id: p.id,
      fullName: p.fullName,
      isActive: p.isActive,
      expected: input.contributionPerPerson,
      paid,
      outstanding: max0(input.contributionPerPerson.minus(paid)),
      overpaid: max0(paid.minus(input.contributionPerPerson)),
      personalPaid,
      expenseShare,
      netBalance: paid.plus(personalPaid).minus(expenseShare),
    };
  });

  const sumNetBalances = sum(participants.map((p) => p.netBalance));
  const difference = sumNetBalances.minus(groupCash);

  return {
    participantCount: roster.length,
    expectedCollection: input.contributionPerPerson.mul(roster.length),
    totalCollected,
    totalOutstanding: sum(participants.map((p) => p.outstanding)),
    totalOverpaid: sum(participants.map((p) => p.overpaid)),
    totalExpenses,
    groupFundedExpenses,
    personalExpenses,
    groupCash,
    budgetRemaining: input.estimatedBudget.minus(totalExpenses),
    participants,
    effectiveExpense,
    reconciliation: { sumNetBalances, groupCash, difference, ok: difference.isZero() },
  };
}

/** Remaining refundable amount of an expense (effective amount; refunds cannot exceed it). */
export function refundableAmount(expense: LedgerExpense, adjustments: LedgerAdjustment[]): Money {
  return max0(effectiveExpenseAmount(expense, adjustments));
}

export { D, ZERO };
