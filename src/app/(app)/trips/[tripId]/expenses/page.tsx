import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDate, formatMoney, todayIso } from "@/lib/finance/format";
import { sum, ZERO } from "@/lib/finance/money";
import { loadLedger, requireTrip } from "@/lib/services/core";
import { combineDateTime } from "@/lib/validation";
import { CategoryAddForm, CategoryRenameForm, ExpenseForm, RefundControl, ReverseExpenseControl } from "./expense-forms";

export const metadata = { title: "Expenses · TripFund" };

type SP = { category?: string; participant?: string; from?: string; to?: string };
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export default async function ExpensesPage({
  params, searchParams,
}: { params: Promise<{ tripId: string }>; searchParams: Promise<SP> }) {
  const { tripId } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);

  const [categories, people] = await Promise.all([
    db.expenseCategory.findMany({ where: { tripId }, orderBy: { name: "asc" } }),
    db.participant.findMany({ where: { tripId }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }] }),
  ]);
  const rows = await db.expense.findMany({
    where: {
      tripId,
      ...(sp.category && categories.some((c) => c.id === sp.category) ? { categoryId: sp.category } : {}),
      ...(sp.participant && people.some((p) => p.id === sp.participant) ? { paidById: sp.participant } : {}),
      ...(isDate(sp.from) || isDate(sp.to)
        ? { incurredAt: { ...(isDate(sp.from) ? { gte: combineDateTime(sp.from!, "00:00") } : {}), ...(isDate(sp.to) ? { lte: combineDateTime(sp.to!, "23:59") } : {}) } }
        : {}),
    },
    include: { category: true, paidBy: { select: { fullName: true } }, adjustments: { orderBy: { createdAt: "asc" } } },
    orderBy: [{ incurredAt: "desc" }, { createdAt: "desc" }],
  });
  const ledger = await loadLedger(tripId);
  const m = (x: Parameters<typeof formatMoney>[0]) => formatMoney(x, trip.currency);
  const locked = trip.status === "COMPLETED" || trip.status === "ARCHIVED";
  const hasFilter = !!(sp.category || sp.participant || sp.from || sp.to);

  // Category totals come from the same effective amounts the ledger uses (post-refund, confirmed only).
  const byCategory = categories
    .map((c) => ({ name: c.name, total: sum(rows.filter((r) => r.categoryId === c.id && r.status === "CONFIRMED").map((r) => ledger.effectiveExpense.get(r.id) ?? ZERO)) }))
    .filter((c) => c.total.greaterThan(0));
  const shown = sum(rows.filter((r) => r.status === "CONFIRMED").map((r) => ledger.effectiveExpense.get(r.id) ?? ZERO));
  const catOpts = categories.map((c) => ({ id: c.id, name: c.name }));
  const peopleOpts = people.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.fullName }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
        <div className="rounded-xl border bg-white p-3"><p className="text-xs text-muted-foreground">Total expenses</p><p data-testid="exp-total" className="font-semibold tabular-nums">{m(ledger.totalExpenses)}</p></div>
        <div className="rounded-xl border bg-white p-3"><p className="text-xs text-muted-foreground">Paid from group fund</p><p data-testid="exp-group" className="font-semibold tabular-nums">{m(ledger.groupFundedExpenses)}</p></div>
        <div className="rounded-xl border bg-white p-3"><p className="text-xs text-muted-foreground">Paid personally</p><p data-testid="exp-personal" className="font-semibold tabular-nums">{m(ledger.personalExpenses)}</p></div>
        <div className="rounded-xl border bg-white p-3"><p className="text-xs text-muted-foreground">Group cash</p><p data-testid="exp-cash" className="font-semibold tabular-nums">{m(ledger.groupCash)}</p></div>
      </div>

      <ExpenseForm
        tripId={tripId} categories={catOpts} participants={peopleOpts} idempotencyKey={randomUUID()} disabled={locked}
        defaults={{ description: "", categoryId: "", amount: "", date: todayIso(), paymentSource: "GROUP_FUND", paidById: "", notes: "", receiptUrl: "" }}
      />

      <form method="get" className="grid gap-2 rounded-xl border bg-white p-3 sm:grid-cols-5" aria-label="Filter expenses">
        <NativeSelect name="category" defaultValue={sp.category ?? ""} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </NativeSelect>
        <NativeSelect name="participant" defaultValue={sp.participant ?? ""} aria-label="Paid by">
          <option value="">Anyone</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
        </NativeSelect>
        <Input type="date" name="from" defaultValue={sp.from} aria-label="From date" />
        <Input type="date" name="to" defaultValue={sp.to} aria-label="To date" />
        <div className="flex gap-2">
          <button type="submit" className={buttonVariants({ variant: "outline" })}>Filter</button>
          {hasFilter ? <a href={`/trips/${tripId}/expenses`} className={buttonVariants({ variant: "ghost" })}>Clear</a> : null}
        </div>
      </form>

      <p className="text-sm text-muted-foreground">
        {rows.length} record{rows.length === 1 ? "" : "s"}{hasFilter ? " (filtered)" : ""} · confirmed total <span data-testid="exp-shown-total">{m(shown)}</span>
      </p>

      {byCategory.length > 0 ? (
        <ul className="flex flex-wrap gap-2 text-sm" aria-label="Totals by category">
          {byCategory.map((c) => <li key={c.name} className="rounded-full border bg-white px-3 py-1">{c.name}: <span className="tabular-nums">{m(c.total)}</span></li>)}
        </ul>
      ) : null}

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No expenses {hasFilter ? "match these filters" : "recorded yet"}.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-white">
          {rows.map((r) => {
            const effective = ledger.effectiveExpense.get(r.id);
            const refunded = sum(r.adjustments.filter((a) => a.type === "REFUND").map((a) => a.amount));
            return (
              <li key={r.id} className="space-y-2 p-3 text-sm" data-testid="expense-row" data-status={r.status}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className={r.status === "REVERSED" ? "text-slate-400 line-through" : ""}>
                    <span className="font-medium">{r.description}</span>
                    <span className="ml-2 tabular-nums">{m(r.amount)}</span>
                    <Badge variant="secondary" className="ml-2">{r.category.name}</Badge>
                  </div>
                  <div className="flex items-center gap-2 text-slate-500">
                    {r.status === "REVERSED" ? <Badge variant="destructive">Reversed</Badge> : null}
                    <span>{formatDate(r.incurredAt)}</span>
                  </div>
                </div>
                <p className="text-slate-500">
                  {r.paymentSource === "GROUP_FUND" ? "Paid from group fund" : `Paid personally by ${r.paidBy?.fullName ?? "?"}`}
                  {r.status === "CONFIRMED" && refunded.greaterThan(0) ? ` · refunded ${m(refunded)} · net ${m(effective ?? ZERO)}` : ""}
                  {r.notes ? ` · ${r.notes}` : ""}
                </p>
                {r.adjustments.map((a) => <p key={a.id} className="text-xs text-slate-500">Refund {m(a.amount)}: {a.reason}</p>)}
                {r.status === "REVERSED" ? <p className="text-xs text-red-700">Reason: {r.reversalReason}</p> : !locked ? (
                  <div className="flex flex-wrap gap-4">
                    <Link href={`/trips/${tripId}/expenses/${r.id}`} className="text-sm underline">Edit / details</Link>
                    <RefundControl tripId={tripId} expenseId={r.id} idempotencyKey={randomUUID()} />
                    <ReverseExpenseControl tripId={tripId} expenseId={r.id} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <section className="space-y-3 rounded-xl border bg-white p-4">
        <h2 className="font-medium">Categories</h2>
        <CategoryAddForm tripId={tripId} disabled={locked} />
        <ul className="grid gap-2 sm:grid-cols-2">
          {categories.map((c) => <li key={c.id}><CategoryRenameForm tripId={tripId} categoryId={c.id} name={c.name} disabled={locked} /></li>)}
        </ul>
      </section>
    </div>
  );
}
