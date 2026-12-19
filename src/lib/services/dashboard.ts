import "server-only";
import { db } from "@/lib/db";
import { categoryTotals } from "@/lib/finance/dashboard";
import type { Money } from "@/lib/finance/money";
import { buildSettlementPlan } from "@/lib/finance/settlement";
import { loadLedger } from "./core";

export interface RecentTransaction {
  id: string;
  kind: "Payment" | "Expense" | "Refund";
  label: string;
  amount: Money;
  /** +1 money in to the group / -1 money out, for colouring only. */
  direction: 1 | -1;
  at: Date;
  reversed: boolean;
}

const RECENT = 8;

/**
 * Everything the dashboard shows, derived from persisted rows via the shared ledger.
 * Nothing here is stored or hand-maintained.
 */
export async function loadDashboard(tripId: string) {
  const ledger = await loadLedger(tripId);

  const [categories, expenses, contributions, refunds] = await Promise.all([
    db.expenseCategory.findMany({ where: { tripId }, select: { id: true, name: true } }),
    db.expense.findMany({
      where: { tripId }, select: { id: true, categoryId: true, status: true, description: true, amount: true, incurredAt: true, createdAt: true },
    }),
    db.contribution.findMany({
      where: { tripId }, orderBy: { createdAt: "desc" }, take: RECENT,
      select: { id: true, amount: true, status: true, paidAt: true, createdAt: true, participant: { select: { fullName: true } } },
    }),
    db.financialAdjustment.findMany({
      where: { tripId, type: "REFUND" }, orderBy: { createdAt: "desc" }, take: RECENT,
      select: { id: true, amount: true, createdAt: true, reason: true, expense: { select: { description: true, status: true } } },
    }),
  ]);

  const recent: RecentTransaction[] = [
    ...contributions.map((c): RecentTransaction => ({
      id: c.id, kind: "Payment", label: c.participant.fullName, amount: c.amount, direction: 1, at: c.createdAt, reversed: c.status === "REVERSED",
    })),
    ...expenses.map((e): RecentTransaction => ({
      id: e.id, kind: "Expense", label: e.description, amount: e.amount, direction: -1, at: e.createdAt, reversed: e.status === "REVERSED",
    })),
    ...refunds.map((r): RecentTransaction => ({
      id: r.id, kind: "Refund", label: r.expense?.description ?? "Refund", amount: r.amount, direction: 1, at: r.createdAt, reversed: r.expense?.status === "REVERSED",
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, RECENT);

  return {
    ledger,
    plan: buildSettlementPlan(ledger),
    categoryBreakdown: categoryTotals(categories, expenses, ledger.effectiveExpense),
    recent,
  };
}
