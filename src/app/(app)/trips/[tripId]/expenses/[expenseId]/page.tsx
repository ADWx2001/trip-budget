import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDate, formatDateTime, formatMoney, plainAmount } from "@/lib/finance/format";
import { requireTrip } from "@/lib/services/core";
import { ExpenseForm } from "../expense-forms";

export const metadata = { title: "Expense · TripFund" };

export default async function ExpenseDetailPage({ params }: { params: Promise<{ tripId: string; expenseId: string }> }) {
  const { tripId, expenseId } = await params;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);
  const expense = await db.expense.findFirst({
    where: { id: expenseId, tripId },
    include: { category: true, paidBy: true, adjustments: { orderBy: { createdAt: "asc" } } },
  });
  if (!expense) notFound();

  const [categories, people, history] = await Promise.all([
    db.expenseCategory.findMany({ where: { tripId }, orderBy: { name: "asc" } }),
    db.participant.findMany({ where: { tripId, isActive: true }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }] }),
    db.auditLog.findMany({ where: { tripId, entityType: "Expense", entityId: expenseId }, orderBy: { createdAt: "desc" } }),
  ]);
  const locked = trip.status === "COMPLETED" || trip.status === "ARCHIVED" || expense.status === "REVERSED";

  return (
    <div className="space-y-6">
      <Link href={`/trips/${tripId}/expenses`} className="text-sm text-slate-500 hover:underline">Back to expenses</Link>
      <div className="flex items-center gap-2">
        <h2 className="text-xl font-semibold">{expense.description}</h2>
        {expense.status === "REVERSED" ? <Badge variant="destructive">Reversed</Badge> : null}
      </div>
      <p className="text-sm text-slate-500">
        {formatMoney(expense.amount, trip.currency)} · {expense.category.name} · {formatDate(expense.incurredAt)} · split: {expense.splitType.toLowerCase()} among participants
      </p>

      <ExpenseForm
        tripId={tripId} expenseId={expense.id} disabled={locked} idempotencyKey={randomUUID()}
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        participants={people.map((p) => ({ id: p.id, name: p.fullName }))}
        defaults={{
          description: expense.description, categoryId: expense.categoryId, amount: plainAmount(expense.amount),
          date: formatDate(expense.incurredAt), paymentSource: expense.paymentSource, paidById: expense.paidById ?? "",
          notes: expense.notes ?? "", receiptUrl: expense.receiptUrl ?? "",
        }}
      />

      <section className="space-y-2">
        <h3 className="font-medium">Change history</h3>
        <ul className="divide-y rounded-xl border bg-white text-sm" data-testid="audit-list">
          {history.map((h) => (
            <li key={h.id} className="flex justify-between gap-2 p-3">
              <span>{h.action}</span><span className="text-slate-500">{formatDateTime(h.createdAt)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
