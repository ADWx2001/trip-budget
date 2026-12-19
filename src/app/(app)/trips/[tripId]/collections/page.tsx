import { randomUUID } from "node:crypto";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime, formatMoney, todayIso } from "@/lib/finance/format";
import { sum } from "@/lib/finance/money";
import { loadLedger, requireTrip } from "@/lib/services/core";
import { combineDateTime } from "@/lib/validation";
import { PaymentForm, ReverseControl } from "./collection-forms";

export const metadata = { title: "Collections · TripFund" };

type SP = { participant?: string; method?: string; from?: string; to?: string };
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export default async function CollectionsPage({
  params, searchParams,
}: { params: Promise<{ tripId: string }>; searchParams: Promise<SP> }) {
  const { tripId } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);

  const method = ["CASH", "BANK_TRANSFER", "OTHER"].includes(sp.method ?? "") ? (sp.method as "CASH" | "BANK_TRANSFER" | "OTHER") : undefined;
  const people = await db.participant.findMany({ where: { tripId }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }] });
  const rows = await db.contribution.findMany({
    where: {
      tripId,
      ...(sp.participant && people.some((p) => p.id === sp.participant) ? { participantId: sp.participant } : {}),
      ...(method ? { method } : {}),
      ...(isDate(sp.from) || isDate(sp.to)
        ? { paidAt: { ...(isDate(sp.from) ? { gte: combineDateTime(sp.from!, "00:00") } : {}), ...(isDate(sp.to) ? { lte: combineDateTime(sp.to!, "23:59") } : {}) } }
        : {}),
    },
    include: { participant: { select: { fullName: true } } },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
  });
  const ledger = await loadLedger(tripId);
  const m = (x: Parameters<typeof formatMoney>[0]) => formatMoney(x, trip.currency);
  const shown = sum(rows.filter((r) => r.status === "CONFIRMED").map((r) => r.amount));
  const locked = trip.status === "COMPLETED" || trip.status === "ARCHIVED";
  const hasFilter = !!(sp.participant || sp.method || sp.from || sp.to);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-3 text-sm">
        <div className="rounded-xl border bg-white p-3"><p className="text-xs text-muted-foreground">Total collected</p><p data-testid="col-collected" className="font-semibold tabular-nums">{m(ledger.totalCollected)}</p></div>
        <div className="rounded-xl border bg-white p-3"><p className="text-xs text-muted-foreground">Expected</p><p className="font-semibold tabular-nums">{m(ledger.expectedCollection)}</p></div>
        <div className="rounded-xl border bg-white p-3"><p className="text-xs text-muted-foreground">Outstanding</p><p data-testid="col-outstanding" className="font-semibold tabular-nums text-red-700">{m(ledger.totalOutstanding)}</p></div>
      </div>

      <PaymentForm
        tripId={tripId} idempotencyKey={randomUUID()} today={todayIso()} disabled={locked}
        participants={people.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.fullName }))}
      />

      <form method="get" className="grid gap-2 rounded-xl border bg-white p-3 sm:grid-cols-5" aria-label="Filter payments">
        <NativeSelect name="participant" defaultValue={sp.participant ?? ""} aria-label="Participant">
          <option value="">All participants</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
        </NativeSelect>
        <NativeSelect name="method" defaultValue={sp.method ?? ""} aria-label="Method">
          <option value="">All methods</option>
          <option value="CASH">Cash</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option>
        </NativeSelect>
        <Input type="date" name="from" defaultValue={sp.from} aria-label="From date" />
        <Input type="date" name="to" defaultValue={sp.to} aria-label="To date" />
        <div className="flex gap-2">
          <button type="submit" className={buttonVariants({ variant: "outline" })}>Filter</button>
          {hasFilter ? <a href={`/trips/${tripId}/collections`} className={buttonVariants({ variant: "ghost" })}>Clear</a> : null}
        </div>
      </form>

      <p className="text-sm text-muted-foreground">
        {rows.length} record{rows.length === 1 ? "" : "s"}{hasFilter ? " (filtered)" : ""} · confirmed total <span data-testid="col-shown-total">{m(shown)}</span>
      </p>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payments {hasFilter ? "match these filters" : "recorded yet"}.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-white">
          {rows.map((r) => (
            <li key={r.id} className="space-y-2 p-3 text-sm" data-testid="payment-row" data-status={r.status}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className={r.status === "REVERSED" ? "text-slate-400 line-through" : ""}>
                  <span className="font-medium">{r.participant.fullName}</span>
                  <span className="ml-2 tabular-nums">{m(r.amount)}</span>
                  <span className="ml-2 text-slate-500">{r.method.replace("_", " ").toLowerCase()}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-500">
                  {r.status === "REVERSED" ? <Badge variant="destructive">Reversed</Badge> : null}
                  <span>{formatDateTime(r.paidAt)}</span>
                </div>
              </div>
              {r.reference || r.description ? <p className="text-slate-500">{[r.reference, r.description].filter(Boolean).join(" · ")}</p> : null}
              {r.status === "REVERSED" ? <p className="text-xs text-red-700">Reason: {r.reversalReason}</p> : !locked ? <ReverseControl tripId={tripId} contributionId={r.id} /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
