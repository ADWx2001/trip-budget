import "server-only";
import { db } from "@/lib/db";
import { categoryTotals } from "@/lib/finance/dashboard";
import { formatDate } from "@/lib/finance/format";
import { buildSettlementPlan } from "@/lib/finance/settlement";
import { loadLedger } from "@/lib/services/core";
import type { Report, Section } from "./model";

const money = (d: { toFixed: (n: number) => string }) => d.toFixed(2);

/** Builds the report for a trip the caller has already proven they own. Everything comes from the ledger. */
export async function buildTripReport(tripId: string): Promise<Report> {
  const trip = await db.trip.findUniqueOrThrow({ where: { id: tripId } });
  const [ledger, categories, expenses, contributions, settlement, people] = await Promise.all([
    loadLedger(tripId),
    db.expenseCategory.findMany({ where: { tripId }, select: { id: true, name: true } }),
    db.expense.findMany({ where: { tripId }, orderBy: { incurredAt: "asc" } }),
    db.contribution.findMany({ where: { tripId }, orderBy: { paidAt: "asc" } }),
    db.settlement.findFirst({
      where: { tripId }, orderBy: { createdAt: "desc" },
      include: { participants: { include: { participant: { select: { fullName: true } } } }, payments: { orderBy: { createdAt: "asc" } } },
    }),
    db.participant.findMany({ where: { tripId }, select: { id: true, fullName: true } }),
  ]);
  const who = (id: string | null) => (id === null ? "Group cash" : people.find((p) => p.id === id)?.fullName ?? "?");
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? "?";
  const plan = buildSettlementPlan(ledger);

  const summary: Section = {
    name: "Summary",
    columns: [{ header: "Item" }, { header: "Amount", money: true }],
    rows: [
      ["Planned budget", money(trip.estimatedBudget)],
      ["Contribution per person", money(trip.contributionPerPerson)],
      ["Participants", String(ledger.participantCount)],
      ["Expected collection", money(ledger.expectedCollection)],
      ["Total collected", money(ledger.totalCollected)],
      ["Outstanding", money(ledger.totalOutstanding)],
      ["Total expenses (after refunds)", money(ledger.totalExpenses)],
      ["Paid from group fund", money(ledger.groupFundedExpenses)],
      ["Paid personally by participants", money(ledger.personalExpenses)],
      ["Group cash", money(ledger.groupCash)],
      ["Budget remaining", money(ledger.budgetRemaining)],
      ["Reconciliation", ledger.reconciliation.ok ? "Balanced" : `Off by ${money(ledger.reconciliation.difference)}`],
    ],
  };

  const participants: Section = {
    name: "Participants",
    columns: [
      { header: "Name" }, { header: "Expected", money: true }, { header: "Paid", money: true }, { header: "Outstanding", money: true },
      { header: "Personal expenses paid", money: true }, { header: "Expense share", money: true }, { header: "Net balance", money: true },
    ],
    rows: ledger.participants.map((p) => [
      p.fullName, money(p.expected), money(p.paid), money(p.outstanding), money(p.personalPaid), money(p.expenseShare), money(p.netBalance),
    ]),
  };

  const contributionRows: Section = {
    name: "Contributions",
    columns: [{ header: "Date" }, { header: "Participant" }, { header: "Amount", money: true }, { header: "Method" }, { header: "Reference" }, { header: "Status" }],
    rows: contributions.map((c) => [formatDate(c.paidAt), who(c.participantId), money(c.amount), c.method, c.reference ?? "", c.status]),
  };

  const expenseRows: Section = {
    name: "Expenses",
    columns: [
      { header: "Date" }, { header: "Description" }, { header: "Category" }, { header: "Amount", money: true },
      { header: "Effective (after refunds)", money: true }, { header: "Paid from" }, { header: "Paid by" }, { header: "Status" },
    ],
    rows: expenses.map((e) => [
      formatDate(e.incurredAt), e.description, catName(e.categoryId), money(e.amount),
      money(ledger.effectiveExpense.get(e.id) ?? e.amount.minus(e.amount)),
      e.paymentSource === "GROUP_FUND" ? "Group fund" : "Personal", e.paidById ? who(e.paidById) : "Group cash", e.status,
    ]),
  };

  const byCategory: Section = {
    name: "Expenses by category",
    columns: [{ header: "Category" }, { header: "Total", money: true }],
    rows: categoryTotals(categories, expenses, ledger.effectiveExpense).map((c) => [c.name, money(c.total)]),
  };

  const sections = [summary, participants, byCategory, contributionRows, expenseRows];

  if (settlement && (settlement.status === "FINALIZED" || settlement.status === "SETTLED")) {
    sections.push({
      name: `Settlement (${settlement.status}, finalized ${settlement.finalizedAt ? formatDate(settlement.finalizedAt) : ""})`,
      columns: [{ header: "Participant" }, { header: "Net balance", money: true }, { header: "Status" }],
      rows: settlement.participants.map((p) => [p.participant.fullName, money(p.netBalance), p.status]),
    });
    sections.push({
      name: "Settlement payments",
      columns: [{ header: "Date" }, { header: "From" }, { header: "To" }, { header: "Amount", money: true }, { header: "Method" }, { header: "Reference" }],
      rows: settlement.payments.map((p) => [formatDate(p.paidAt), who(p.senderId), who(p.receiverId), money(p.amount), p.method, p.reference ?? ""]),
    });
  } else {
    sections.push({
      name: "Settlement preview (not finalized)",
      columns: [{ header: "From" }, { header: "To" }, { header: "Amount", money: true }],
      rows: plan.transfers.map((t) => [who(t.from), who(t.to), money(t.amount)]),
    });
  }

  return {
    title: `${trip.name} - trip report`,
    subtitle: `${trip.destination}, ${formatDate(trip.startDate)} to ${formatDate(trip.endDate)}`,
    currency: trip.currency,
    generatedAt: new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC",
    sections,
  };
}
